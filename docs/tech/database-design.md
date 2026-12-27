# 数据库设计

用户把一段对话整理成知识文档，随后开始复述。这个过程会留下对话消息、工作流状态、文档正文和评估报告。它们通过标识关联，但各自有不同的保存期限。**即使删除原文，已有的复述草稿仍能继续，历史报告也能追溯当时的评估依据。**

| 想了解的问题                                     | 阅读入口                                                                            |
| ------------------------------------------------ | ----------------------------------------------------------------------------------- |
| 数据存在哪里，谁维护表结构？                     | [总体架构](#1-总体架构) · [数据库初始化与迁移](#6-数据库初始化与迁移)               |
| 如何从一条对话找到生成的文档？                   | [核心数据模型](#2-核心数据模型) · [Mastra 与业务数据协同](#3-mastra-与业务数据协同) |
| 如何避免串用其他用户的配置、重复保存或覆盖历史？ | [数据完整性与一致性](#4-数据完整性与一致性)                                         |
| 游客记录和观测数据何时清理？                     | [数据生命周期](#5-数据生命周期)                                                     |

## 1 总体架构

### 1.1 双数据库架构

下图使用[开发环境](../../.env.example)的默认库名。两个库可以位于同一 PostgreSQL 实例，分别使用独立连接池。

```mermaid
flowchart TD
    B["Agent 后端"] --> P["业务连接池 · 上限 10"]
    B --> Q["观测连接池 · 上限 5"]
    subgraph Business["业务库 feynman_app"]
        U["auth · 用户与登录会话"]
        A["app · 配置与业务记录"]
        M["mastra · 对话记忆与工作流"]
    end
    subgraph Observability["观测库 feynman_observability"]
        O["mastra · Span、日志与指标"]
    end
    P --> U
    P --> A
    P --> M
    Q --> O
```

[连接池初始化](../../apps/agent/src/db/pools.ts)要求两个库的连接目标不同。[Mastra 存储](../../apps/agent/src/mastra/storage/postgres.ts)默认使用业务池，仅将观测数据交给观测池。观测库故障时可以暂停导出，业务继续运行。同一实例上的两库仍共享磁盘和计算资源。

### 1.2 Schema 与数据所有权

| 数据位置        | 谁负责读写                                                       | 以这里的数据为准                       |
| --------------- | ---------------------------------------------------------------- | -------------------------------------- |
| 业务库 `auth`   | [Better Auth 与 Drizzle](../../apps/agent/src/auth/auth.ts)      | 用户、账号、登录会话                   |
| 业务库 `app`    | 应用服务与 [Drizzle](../../apps/agent/src/db/schema.ts)          | 模型配置、文档生成任务、复述与评估结果 |
| 业务库 `mastra` | [Mastra Storage](../../apps/agent/src/runtime/mastra.ts)         | 对话线程、消息、记忆与工作流执行状态   |
| 观测库 `mastra` | [StudioExporter](../../apps/agent/src/observability/exporter.ts) | 运行诊断记录，允许按容量清理           |

两库都有名为 `mastra` 的 Schema。查询前先确认连接的数据库，尤其要区分用于对话记忆的 `mastra_observational_memory` 和用于诊断的观测事件表。前者属于业务库。

## 2 核心数据模型

### 2.1 核心业务实体关系图

下图只画[表定义](../../apps/agent/src/db/schema.ts)中实际存在的部分外键。每条关系从被引用表指向持有外键的表。为便于阅读，省略了部分用户归属关系。

```mermaid
erDiagram
    USER ||..o{ MODEL_CONNECTIONS : "拥有"
    MODEL_CONNECTIONS ||..o{ MODEL_ENTRIES : "包含"
    MODEL_ENTRIES |o..o{ KNOWLEDGE_RUNS : "大纲模型绑定"
    KNOWLEDGE_RUNS |o..o| KNOWLEDGE_DOCUMENTS : "生成"
    USER ||..o{ RETELLING_SESSIONS : "发起"
    RETELLING_SESSIONS ||..o{ RETELLING_SEGMENTS : "记录转写片段"
    RETELLING_SESSIONS ||..o{ RETELLING_REPORTS : "保存逐轮报告"
```

`USER` 对应 `auth.user`，其余实体对应 `app` 下的同名小写表。一个任务最多生成一篇文档。导入文档没有生成任务，因此这条关系两端都可为空。

图中省略了两条由应用维护的逻辑关联。对话线程通过 `threadId` 关联知识生成任务，知识文档通过 `documentId` 关联复述会话。下文用 TypeScript 字段名表示标识，例如 `userId` 对应应用表中的 `user_id`。

### 2.2 用户与模型配置

一个用户可以配置多个服务连接，每个连接可提供多个模型。把连接、模型和默认选择分开保存，用户切换默认模型时只需更新选择。

| 表                      | 保存什么                                       | 关键约束                             |
| ----------------------- | ---------------------------------------------- | ------------------------------------ |
| `auth.user`             | 用户身份，含匿名用户标识                       | `id` 是业务数据的归属依据            |
| `app.model_connections` | 服务商、接入地址、凭据来源                     | 同一用户的服务商与地址组合唯一       |
| `app.model_entries`     | 连接下的模型 ID、上下文窗口、推理档位          | 同一连接不能重复登记同一模型         |
| `app.user_settings`     | 默认模型、工作流模型选择、当前语音和搜索服务商 | 以 `userId` 为主键，每位用户至多一行 |

例如，一个连接中可同时登记模型 A 和 B。用户日常对话默认选 A，生成知识文档时可以为大纲和正文分别绑定模型。任务登记时会记录两阶段的模型和连接，便于后续按任务查找。

### 2.3 对话与知识文档

```mermaid
flowchart LR
    T["Mastra 对话线程"] -->|选取消息范围| R["knowledge_runs 生成任务"]
    R -->|保存结果| G["generated 文档"]
    I["导入内容"] --> D["imported 文档"]
    G --> K["knowledge_documents"]
    D --> K
```

| 文档来源 | `threadId` | `runId`  | 如何追溯                               |
| -------- | ---------- | -------- | -------------------------------------- |
| 对话生成 | 必填       | 必填     | 先找到生成任务，再定位原对话和消息锚点 |
| 外部导入 | 必须为空   | 必须为空 | 直接按用户与文档 ID 查找               |

[来源检查约束](../../apps/agent/drizzle/0012_document_import.sql)保证两种来源的字段组合有效。两者共用标题、正文、收藏和最近访问时间，正文长度限制为 1 至 200,000 个字符。

### 2.4 复述与评估报告

从同一篇文档可以多次开始复述。一次复述可包含多个录音片段，也可以在纠正转写后重新评估。

| 表                   | 一行代表什么 | 保存内容                                       |
| -------------------- | ------------ | ---------------------------------------------- |
| `retelling_sessions` | 一次复述     | 文档快照、查阅模式、录音状态、最终报告 ID      |
| `retelling_segments` | 一段转写     | 片段序号、文字、时长。同一会话内序号唯一       |
| `retelling_reports`  | 一轮评估     | 该轮转写、知识点掌握情况、总结、变化和追问建议 |

查看当前草稿时读取会话和片段。回看第 1 轮评估时，读取第 1 轮报告保存的转写，后续纠错不会改变这份记录。

## 3 Mastra 与业务数据协同

### 3.1 数据管理边界

同一次生成任务同时涉及框架执行状态和产品状态。排查问题时，可以按要回答的问题选择数据来源。

| 问题                                         | 查询位置                                                                    |
| -------------------------------------------- | --------------------------------------------------------------------------- |
| 当时有哪些消息，归属哪个用户？               | Mastra Memory 的线程、消息和资源记录                                        |
| 工作流执行到哪一步，恢复执行需要哪些上下文？ | Mastra Workflow 的运行记录和快照                                            |
| 页面应显示什么任务状态，哪个阶段被阻塞？     | `app.knowledge_runs` 的 `status`、`suspendedStep`、`blockedStage` 等字段    |
| 用户现在能打开哪份正文？                     | `app.knowledge_documents`，包含保存后的编辑结果                             |
| 哪一步耗时较长？                             | 观测库中采集到的 Trace 和 Span，详见[可观测性设计](observability-design.md) |

### 3.2 跨模块数据关联

下面展示[知识文档生成](../../apps/agent/src/services/document/workflow.ts)正常完成时的关键读写。应用先登记任务并返回标识，工作流随后执行。

```mermaid
sequenceDiagram
    participant UI as 前端
    participant S as 文档服务
    participant M as Mastra
    participant DB as app 业务表
    UI->>S: 从指定 threadId 生成文档
    S->>M: 校验线程归属并读取历史消息
    S->>S: 记录最后可见消息，绑定模型，生成 runId
    S->>DB: 登记 knowledge_runs，状态为 running
    S-->>UI: 返回 runId
    S->>M: 用相同 runId 和 resourceId 创建工作流运行
    M-->>S: 生成结果进入保存阶段
    S->>DB: 在同一事务写入文档并标记任务完成
```

| 标识                    | 连接的数据                                                                       |
| ----------------------- | -------------------------------------------------------------------------------- |
| `userId` / `resourceId` | [身份解析](../../apps/agent/src/auth/identity.ts)将用户 ID 作为 Mastra 的资源 ID |
| `threadId`              | 对话线程、线程执行记录和该线程发起的多次生成任务                                 |
| `anchorMessageId`       | 登记任务时最后一条可见消息的 ID，用来标记本次生成的对话边界                      |
| `runId`                 | 本次工作流运行、`knowledge_runs.id` 和生成文档的 `runId`                         |

**排查示例**　用户在同一对话中生成过两篇文档。用 `threadId` 能找到两次任务。要确定其中一篇用了哪个模型，应按该文档的 `runId` 和当前用户查询对应任务。

## 4 数据完整性与一致性

### 4.1 数据归属与复合外键

仅检查模型 ID 是否存在，无法阻止用户 A 的生成任务误用用户 B 的模型。项目在关键引用中加入用户 ID，让数据库在写入时同时验证归属。

| 引用表                                    | 复合外键                    | 必须匹配的目标                 |
| ----------------------------------------- | --------------------------- | ------------------------------ |
| `model_entries`                           | `(connectionId, userId)`    | 同一用户的服务连接             |
| `knowledge_runs`                          | `(modelEntryId, userId)`    | 同一用户的模型条目             |
| `knowledge_documents`                     | `(runId, userId, threadId)` | 同一用户、同一对话中的生成任务 |
| `retelling_segments`、`retelling_reports` | `(sessionId, userId)`       | 同一用户的复述会话             |

这些约束保护写入关系。读取时仍要限制访问范围，例如[文档服务](../../apps/agent/src/services/document/documents.ts)同时按文档 ID 和当前用户 ID 查询。

### 4.2 快照与版本控制

创建复述时，后端在[同一事务](../../apps/agent/src/services/retelling/sessions.ts)内读取当前用户的文档并保存标题、正文和内容指纹。`documentId` 只标识来源，没有指向原文的外键，因此[删除原文后仍可完成已有草稿](../../apps/agent/tests/integration/api/retelling-finish.integration.ts)。

```mermaid
flowchart LR
    A["文档正文 V1"] -->|开始复述| B["会话 A 保存 V1 快照"]
    A -->|编辑正文| C["文档正文 V2"]
    C -->|再次开始复述| D["会话 B 保存 V2 快照"]
    B --> E["报告 1 · 转写快照"]
    B -->|修正转写后再评估| F["报告 2 · 新转写快照"]
```

图中的 V1、V2 代表不同正文。每轮报告保存当时的转写和评估结果，评估依据的原文保存在所属会话中。

| 字段                | 回答的问题                       | 更新规则                                                                                         |
| ------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------ |
| `contentVersion`    | 基于哪份原文？                   | 取[正文的 SHA-256 摘要](../../apps/agent/src/services/document/documents.ts)，收藏或访问不改变它 |
| `revision`          | 客户端操作是否基于当前会话状态？ | 修改草稿等操作校验修订号，过期请求被拒绝                                                         |
| `transcriptVersion` | 评估的是哪一版转写？             | 追加转写只推进转写版本，纠正文稿时内容有变化才推进                                               |

[报告表](../../apps/agent/drizzle/0015_retelling_reports.sql)分别约束同一会话内的转写版本和评估轮次唯一。删除复述会话时，其转写片段与报告会级联删除。

### 4.3 事务与并发控制

以重复保存为例，[文档服务](../../apps/agent/src/services/document/documents.ts)在事务内锁定当前用户的任务行，再依据任务状态和已有结果决定是否写入。

```mermaid
flowchart TD
    A["锁定任务行，检查状态"] -->|失败、取消中或已取消| B["拒绝写入"]
    A -->|状态允许| C{"已有对应文档？"}
    C -->|有| D["返回已有文档 ID"]
    C -->|无| E{"任务已有 savedAt？"}
    E -->|有| F["文档已删除，拒绝再次创建"]
    E -->|无| G["插入文档，更新 completed 和 savedAt"]
```

即使原文被删除，任务仍保留保存时间。这使得延迟到达的重复请求无法重新创建用户已删除的文档。相关场景见[文档集成测试](../../apps/agent/tests/integration/api/documents.integration.ts)。

| 其他并发场景             | 防护机制                                                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| 旧执行晚于新执行返回     | [执行服务](../../apps/agent/src/services/execution/execution.ts)用租约协调同一线程的执行权，写入前核对 `thread_executions.generation` |
| 评估期间转写被修改       | [报告保存](../../apps/agent/src/services/retelling/reports.ts)按用户、文档和内容版本加事务锁，重新检查评估令牌、有效期与转写版本      |
| 多个游客同时争用剩余额度 | [额度事务](public-ai-service-design.md#并发请求如何共享额度)锁定全站和单游客计数行，先预占再结算                                      |

## 5 数据生命周期

### 5.1 游客数据清理

[清理任务](../../apps/agent/src/services/guest/cleanup.ts)只处理匿名用户。每批最多领取 25 个工作区，用 `FOR UPDATE SKIP LOCKED` 跳过其他实例已锁定的记录。

| 阶段 | 处理规则                                                                                                                       |
| ---- | ------------------------------------------------------------------------------------------------------------------------------ |
| 筛选 | 已退役、连续 7 天未活跃，或上次删除租约已过期的工作区。设置了重试时间时还需等到期                                              |
| 领取 | 标记为 `deleting`，设置 5 分钟租约，并删除登录会话                                                                             |
| 检查 | 再次确认匿名身份。仍有未结算请求、有效评估、近期录音或活跃工作流时延后清理                                                     |
| 回收 | 在事务中先[清理 Mastra 记录](../../apps/agent/src/mastra/storage/guest-cleanup.ts)，再删除匿名用户，触发相关业务外键的级联删除 |
| 失败 | 工作区退回 `retired`，1 分钟后可再次尝试                                                                                       |

### 5.2 观测数据清理

观测库按容量回收分区。默认每 5 分钟检查一次，超过 10 GiB 时，尝试降到 8 GiB。

```text
统计 Span、日志和指标分区 → 超过阈值后加锁复查 → 从最早关闭的可删分区开始回收
```

[清理器](../../apps/agent/src/observability/capacity.ts)跳过未关闭分区和与未完成步骤有关联的分区。没有安全候选时会告警并停止，因此阈值不能保证固定保留天数或磁盘占用上限。详见[容量管理](observability-design.md#容量管理)。

## 6 数据库初始化与迁移

首次在本地运行源码时，准备好开发环境配置后，按以下顺序初始化。完整前置条件见[快速开始](../operation/quick-start.md)。

| 顺序 | 在项目根目录执行  | 结果                                                                                                                |
| ---- | ----------------- | ------------------------------------------------------------------------------------------------------------------- |
| 1    | `pnpm db:up`      | 启动 PostgreSQL。首次初始化空数据目录时，[初始化脚本](../../docker/postgres/init.sql)创建两个数据库和各自的登录角色 |
| 2    | `pnpm db:migrate` | 将已有的 [SQL 迁移](../../apps/agent/drizzle)应用到业务库                                                           |
| 3    | `pnpm dev`        | 后端[初始化 Mastra 存储](../../apps/agent/src/runtime/mastra.ts)，按配置启用观测域                                  |

**修改表结构时**，先更新 [schema.ts](../../apps/agent/src/db/schema.ts)，运行 `pnpm db:generate` 并审查生成的 SQL，再运行 `pnpm db:migrate`。拉取已有迁移时直接执行迁移即可。

[Drizzle 配置](../../apps/agent/drizzle.config.ts)只管理 `auth` 和 `app`，两库中的 `mastra` 由框架维护。[迁移入口](../../apps/agent/src/db/migration-url.ts)要求 `DATABASE_URL` 指向 `feynman_app`。各环境的连接配置见[环境和数据隔离](isolation.md)。
