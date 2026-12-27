# 项目架构设计

## 设计目标

- 支持跨端共享数据，先支持 Web 和桌面端，并为后续支持移动端预留快速扩展的能力
- 支持用户自托管和云公共服务两种工作方式，并让本地自托管部署和使用的门槛尽可能低
- 支持多用户隔离，同时支持用户无需注册登录也可低门槛试用
- 控制系统复杂度，保持模块职责和代码结构的清晰，尽力降低理解和维护的成本

## 一、架构分层模型

> 本章回答：
>
> - 整个系统由哪些部分组成
> - Mastra 如何参与业务、哪些事情交给智能体完成、哪些事情由确定性的业务代码完成

![image-20261225114354938](https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261225114355163.png)

| 架构分层   | 核心职责                                               | 主要技术                                       |
| ---------- | ------------------------------------------------------ | ---------------------------------------------- |
| 表现层     | 用户交互、界面渲染、客户端状态管理与平台适配           | React、Electron、TanStack Router、assistant-ui |
| 接口层     | 请求接入、身份认证、参数校验与通信协议处理             | Hono、Better Auth、Zod、WebSocket              |
| 业务服务层 | 执行业务规则、协调业务流程、管理资源与任务生命周期     | TypeScript、Node.js                            |
| AI 能力层  | 智能体运行、工作流编排、上下文管理、工具调用与模型适配 | Mastra、AI SDK                                 |
| 数据存储层 | 持久化用户数据、业务数据、AI 记忆及运行观测数据        | PostgreSQL、Drizzle ORM                        |
| 第三方服务 | 提供模型推理、联网搜索与语音识别等外部能力             | 各服务供应商 API                               |

## 二、Monorepo 职责划分

> 本章回答：
>
> - 各模块职责是什么、依赖关系长什么样
> - `apps/web` 如何获得 `apps/agent` 的接口类型
> - `packages/contracts` 为什么需要独立存在
> - `apps/desktop` 如何消费 Web 构建产物

项目采用 pnpm Workspace 管理 Monorepo，按照应用与共享包划分为 `apps` 和 `packages` 两个目录，包含四个应用模块和一个公共契约模块。

### 模块依赖关系

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261225120615038.png" alt="image-20261225120614971" style="zoom:50%;" />

_实线表示源码、类型或构建依赖，虚线表示运行时通信，箭头指向被依赖的模块_

### 模块职责

| 模块                 | 定位       | 核心职责                                                                         |
| -------------------- | ---------- | -------------------------------------------------------------------------------- |
| `apps/home`          | 产品介绍页 | 产品介绍、功能演示、应用访问与下载引导                                           |
| `apps/web`           | Web 客户端 | 页面渲染、用户交互、路由管理、客户端状态管理与后端通信，同时为桌面端提供界面实现 |
| `apps/desktop`       | 桌面客户端 | Electron 窗口管理、Web 资源加载、系统权限管理、平台适配与应用打包                |
| `apps/agent`         | 业务后端   | API 接入、身份认证、业务逻辑、AI 能力编排与数据持久化                            |
| `packages/contracts` | 共享契约   | 定义前后端共享的业务类型、常量、消息协议与运行时校验规则                         |

### 模块边界约束

- **Home 独立运行**，不依赖其他应用的业务实现。
- **Desktop 复用 Web**，负责桌面平台特有能力，业务界面统一由 Web 实现。
- **Web 与 Agent 保持运行时独立**，通过网络协议通信，编译期间通过 Agent 导出的 RPC 类型获得接口类型约束。
- **Contracts 保持单向依赖**，由 Web 和 Agent 共同引用，不反向依赖任何应用模块。

## 三、运行架构与部署拓扑

> 本章回答：
>
> - 代码运行在哪里、有哪些独立进程

项目采用前后端分离的运行架构。Web 与桌面端共用同一套前端代码，后端采用模块化单体架构，API 服务、业务逻辑、Mastra 智能体与工作流运行在同一个 Node.js 进程中。

### 本地开发运行架构

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261225120554395.png" alt="image-20261225120554318" style="zoom:50%;" />

本地开发环境下，前后端直接在宿主机运行，Docker 负责提供 PostgreSQL 数据库。

| 运行单元   | 运行环境         | 默认端口 | 职责                                      |
| ---------- | ---------------- | -------- | ----------------------------------------- |
| 浏览器     | 宿主机           | —        | 加载并执行 React 应用                     |
| Electron   | 宿主机           | —        | 管理桌面窗口，在渲染进程中执行 React 应用 |
| Vite       | Node.js 独立进程 | 3000     | 提供前端资源与热更新                      |
| Agent      | Node.js 独立进程 | 4111     | 提供 API、业务服务与 AI 运行时            |
| PostgreSQL | Docker 容器      | 5432     | 提供业务库和观测库                        |

浏览器和 Electron 分别代表两种开发入口，均从 Vite 加载前端资源，并直接访问后端服务。产品介绍页 `apps/home` 可通过独立的 Vite 开发服务器按需启动，图中省略。

### 本地 Docker 自托管部署架构

自托管模式通过 Docker Compose 将前端、后端和数据库部署在同一台宿主机上，无需额外配置 Node.js 运行环境或独立的数据库服务。

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261225141036003.png" alt="image-20261225141035375" style="zoom:50%;" />

自托管环境下，Docker Compose 管理三个常驻容器和一个一次性迁移容器。

| 容器     | 内部端口 | 宿主机端口映射 | 职责                               |
| -------- | -------- | -------------- | ---------------------------------- |
| web      | 8080     | 127.0.0.1:8080 | 静态资源托管与反向代理             |
| agent    | 4111     | 不映射         | 业务服务与 AI 运行时               |
| postgres | 5432     | 不映射         | 业务数据与观测数据存储             |
| migrate  | —        | 不映射         | 启动阶段执行数据库迁移，完成后退出 |

数据库通过 Docker Volume `pgdata` 持久化存储，容器重建后仍可保留原有数据。

Docker Compose 通过健康检查和服务依赖关系控制启动顺序。

![image-20261225141320314](https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261225141320401.png)

为什么给 Migrate 单独用一个容器？

这样设计，主要是为了**将数据库结构变更与应用服务的启动解耦**。

### 生产环境部署架构

以当前云端部署方案为例，应用服务通过 Docker Compose 部署在云服务器上，数据库使用独立的云数据库 RDS。

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261225121049042.png" alt="image-20261225121048992" style="zoom:50%;" />

生产环境（启用 HTTPS）中，云服务器上常驻运行两个应用容器。

| 部署单元     | 运行位置 | 职责                                                                   |
| ------------ | -------- | ---------------------------------------------------------------------- |
| Web 容器     | ECS      | 运行 Caddy，托管 Web 应用和产品介绍页的静态资源，负责 HTTPS 与反向代理 |
| Agent 容器   | ECS      | 运行 Node.js 后端，通过容器内部网络提供服务                            |
| Migrate 容器 | ECS      | 发布时按需执行数据库迁移，完成后退出                                   |
| PostgreSQL   | RDS      | 独立提供数据持久化服务                                                 |
| Electron     | 用户设备 | 加载安装包内的前端资源，连接云端后端服务                               |

### 三种运行环境对比

| 对比项                 | 本地开发         | 自托管部署         | 云端生产部署           |
| ---------------------- | ---------------- | ------------------ | ---------------------- |
| 部署位置               | 开发者本机       | 用户宿主机         | 云服务器 ECS           |
| Web 资源托管           | Vite             | Caddy              | Caddy                  |
| Desktop 资源加载       | Vite             | 安装包内置         | 安装包内置             |
| 后端运行环境           | 宿主机 Node.js   | Docker             | Docker                 |
| 数据库                 | 本地 Docker      | 本地 Docker        | 云数据库 RDS           |
| 常驻应用及数据库容器数 | 1                | 3                  | 2                      |
| 后端访问方式           | 客户端直连       | Caddy 反向代理     | Caddy 反向代理         |
| 默认访问入口           | `localhost:3000` | `127.0.0.1:8080`   | 公网域名（启用 HTTPS） |
| 通信协议               | HTTP / WS        | HTTP / WS          | HTTPS / WSS            |
| 数据库迁移             | 开发命令         | Compose 启动时执行 | 发布流程按需执行       |

**三种运行环境共享同一套业务代码和逻辑架构，差异主要体现在资源交付方式、进程运行环境、网络拓扑和基础设施配置上**。

## 四、通信方式与接口契约

> 本章回答：
>
> - 各模块之间如何交换数据
> - 类型一致性、类型安全如何保证

### 通信方式与选型

根据不同业务场景对**实时性**、**数据传输方向**和**任务生命周期**的要求，采用四种主要的前后端通信模式。

| 通信方式        | 适用场景                             | 技术实现               | 选型原因                                 |
| --------------- | ------------------------------------ | ---------------------- | ---------------------------------------- |
| HTTP 请求与响应 | 会话管理、知识库、用户设置、评估报告 | Hono RPC               | 请求与响应边界明确，易于实现接口类型推导 |
| HTTP 流式响应   | AI 对话                              | SSE、AI SDK            | 服务端持续输出生成内容，客户端增量渲染   |
| HTTP 轮询       | 知识文档生成                         | HTTP + 任务状态查询    | 支持长时间运行、人工审阅、暂停与恢复     |
| WebSocket       | 实时语音复述                         | WebSocket + PCM + JSON | 支持音频上传与转写结果返回的实时双向通信 |

#### HTTP 请求与响应

普通业务接口采用 Hono RPC 构建类型安全的 HTTP 客户端，前端可以直接获得接口路径、请求参数和响应数据的类型提示。

#### SSE

AI 对话采用 AI SDK 的 UI Message Stream 协议，通过 HTTP 流式响应持续返回模型生成的内容：

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261225142607825.png" alt="image-20261225142607780" style="zoom:50%;" />

用户发送消息后，主要的数据传输方向为服务端向客户端持续输出。HTTP 流式响应可以满足这一需求，同时复用现有 HTTP 请求的身份认证、错误处理和取消机制。

#### HTTP 轮询

知识文档生成涉及大纲生成、人工审阅、正文生成和最终确认，整个任务可能跨越较长时间。

采用异步任务机制。客户端提交生成请求后，服务端返回任务 ID 并在后台继续执行，客户端通过定时查询获取任务进度，无需长时间保持 HTTP 连接。

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261225142932862.png" alt="image-20261225142932817" style="zoom:50%;" />

采用轮询主要基于以下考虑：

- 任务生命周期独立于单次 HTTP 请求（HTTP 请求结束后，服务端的任务仍然可以继续执行）。
- 任务进度对实时性要求较低。
- 用户重新打开页面后，可以通过 `runId` 查询任务状态。

当前实现中，任务生成期间默认每 1.5 秒查询一次，等待人工审阅期间降至每 5 秒一次（此处的轮询是为了实现跨标签页/跨端同步）。

#### WebSocket

实时语音复述需要客户端持续上传音频，同时接收服务端返回的语音识别结果。

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261225143158285.png" alt="image-20261225143158225" style="zoom:50%;" />

WebSocket 在同一条连接上支持双向数据传输，能够同时传递二进制音频数据和 JSON 控制消息，满足实时语音交互对延迟和连续性的要求。

| 数据类型       | 传输方向        | 数据格式       |
| -------------- | --------------- | -------------- |
| 音频数据       | 客户端 → 服务端 | PCM 二进制数据 |
| 控制消息       | 客户端 → 服务端 | JSON           |
| 转写结果       | 服务端 → 客户端 | JSON           |
| 状态与异常事件 | 服务端 → 客户端 | JSON           |

### 接口契约与类型一致性

项目采用 TypeScript 全栈开发，通过 **Hono RPC 类型推导、Monorepo 共享契约和 Zod 运行时校验** 三种机制，共同保证前后端接口的一致性。

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261225143307110.png" alt="image-20261225143307020" style="zoom:50%;" />

#### Hono RPC 类型推导

普通 HTTP 接口以后端路由定义作为类型来源，前端通过 TypeScript 类型推导获得完整的接口类型。

以收藏知识文档接口为例。

**第一步：后端定义接口契约**

后端通过 Zod 描述请求参数和响应结构，并通过 Hono 注册路由。

以下为简化后的代码示例：

```typescript
const favorite = createRoute({
  method: 'patch',
  path: '/knowledge-docs/{id}/favorite',
  request: {
    params: z.object({
      id: z.string(),
    }),
    body: body(
      z.object({
        favorite: z.boolean(),
      }),
    ),
  },
  responses: {
    200: json(documentResult, '已更新的收藏状态'),
  },
})
```

**第二步：导出后端路由类型**

后端从实际注册的路由中提取接口类型，统一导出 `AppType` 和 `StreamAppType`。

通过 TypeScript 编译器生成类型声明文件。

```
apps/agent/
├── src/api/rpc.ts
├── tsconfig.rpc.json
└── .rpc/
    └── api/
        └── rpc.d.ts
```

其中 `.rpc` 目录由以下命令生成：

```bash
pnpm --filter agent rpc:types
```

编译配置启用 `emitDeclarationOnly`，仅生成类型声明文件。开发期间，`pnpm dev` 会监听后端类型变化并自动更新声明。

**第三步：前端创建类型安全的客户端**

```typescript
import { hc } from 'hono/client'
import type { AppType } from '@agent-rpc'

const client = hc<AppType>(origin)
```

前端通过 TypeScript 路径别名 `@agent-rpc` 引用后端生成的类型声明，无需将后端业务实现打包到浏览器中。

**第四步：前端调用接口**

```typescript
const response = await client['knowledge-docs'][':id'].favorite.$patch({
  param: {
    id: 'doc-123',
  },
  json: {
    favorite: true,
  },
})

if (response.status === 200) {
  const result = await response.json()
  console.log(result.document)
}
```

整个调用过程中，TypeScript 可以自动推导并检查：

- 接口路径是否存在。
- HTTP 请求方法是否正确。
- 路径参数、查询参数和请求体是否合法。
- 响应数据结构是否正确。
- 不同 HTTP 状态码对应的响应类型。

如果后端将 `favorite` 字段从布尔类型修改为字符串类型，更新类型声明后，前端原有调用将在类型检查阶段报错。

#### Monorepo 共享契约

Hono RPC 主要解决路由级别的接口类型一致性。部分跨越具体 HTTP 接口的公共定义，则统一维护在 `packages/contracts` 中。

```
packages/contracts/src/
├── context.ts            # 上下文相关定义
├── conversations.ts      # 对话相关公共定义
├── public-service.ts     # 公共服务与额度错误协议
├── retelling-stream.ts   # 复述 WebSocket 消息协议
├── settings.ts           # 设置相关类型与常量
└── index.ts              # 统一导出
```

例如，复述 WebSocket 中客户端发送的控制消息，通过共享 Zod Schema 定义：

```typescript
export const StreamClientMessageSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('start'),
    expectedUserId: z.string().min(1),
    revision: z.int().nonnegative(),
    action: z.enum(['new', 'resume']),
  }),
  z.strictObject({
    type: z.literal('stop'),
    reason: z.enum(['pause', 'segment']),
  }),
])

export type StreamClientMessage = z.output<typeof StreamClientMessageSchema>
```

前后端共同引用这份定义，同时获得 TypeScript 类型和运行时数据校验能力。

#### Zod 运行时校验

TypeScript 提供编译期类型检查，但实际经过网络传输的数据仍可能出现格式错误、字段缺失或版本不兼容等问题。因此，项目在关键通信边界使用 Zod 进行运行时校验。

| 校验位置            | 校验内容                     | 实现方式                            |
| ------------------- | ---------------------------- | ----------------------------------- |
| HTTP 服务端请求入口 | 路径参数、查询参数、请求体   | Hono + Zod                          |
| HTTP 服务端响应出口 | 业务响应数据结构             | Zod `safeParse`                     |
| WebSocket 服务端    | 客户端控制消息               | `StreamClientMessageSchema.parse()` |
| WebSocket 客户端    | 服务端返回事件               | `StreamEventSchema.parse()`         |
| AI 对话服务端       | 消息列表、会话标识等请求参数 | Zod                                 |
| AI 对话客户端       | 流式消息协议                 | AI SDK                              |

#### 三种机制的职责划分

| 机制               | 解决的问题                         | 生效阶段       |
| ------------------ | ---------------------------------- | -------------- |
| Hono RPC           | 前后端 HTTP 接口定义不同步         | 编译期         |
| packages/contracts | 跨模块公共类型、常量和协议重复定义 | 编译期及运行时 |
| Zod                | 实际传输的数据与预期结构不一致     | 运行时         |

项目还通过 [rpc.type-test.ts](apps/web/src/lib/http/rpc.type-test.ts) 编写编译期类型测试，验证错误请求参数、不存在的接口路径、错误的响应字段访问等情况能够被 TypeScript 拦截。

### 通信层的统一处理

前端通过统一的 HTTP 请求封装处理工作区身份、请求取消及异常响应，减少各业务模块中的重复逻辑。

| 通用能力       | 实现机制                          | 作用                                   |
| -------------- | --------------------------------- | -------------------------------------- |
| 身份认证       | Session Cookie                    | 服务端识别当前用户                     |
| 身份一致性校验 | `X-Expected-User-Id`              | 检测多标签页切换账号导致的身份变化     |
| 请求取消       | `AbortController` / `AbortSignal` | 工作区销毁或用户取消操作时终止请求     |
| 异常处理       | HTTP 状态码与业务错误码           | 区分身份失效、资源冲突、额度不足等异常 |
| 请求追踪       | `X-Request-Id`                    | 关联客户端请求与服务端日志             |

WebSocket 由于连接方式存在差异，在建立连接后的 `start` 控制消息中传递预期用户 ID 和资源版本信息，由后端完成一致性检查。

## 五、Agent 后端架构

> 本章回答：
>
> - 业务逻辑、AI 能力、基础设施如何组织
> - 为什么对话用 Agent、知识文档生成用 workflow
> - 如何根据不同用户、不同会话动态选择模型、凭据和工具？
> - 会话级记忆和用户级工作记忆如何划分？

[《Agent 后端架构》](./backend-architecture.md)

## 六、Web 前端架构

> 本章回答：
>
> - 页面、业务模块、状态如何组织

[《Web 前端架构》](./web-architecture.md)

建议组织思路：

- **静态结构**：目录划分、模块职责、依赖方向。
- **运行结构**：React 组件树、Provider 层级、路由与挂载关系。
- **状态结构**：状态归属、生命周期、持久化与销毁时机。

重点回答：

- 多会话后台并行生成。
- 页面卸载后聊天运行时仍能继续运行。
- 工作区切换时的状态清理与请求取消。
- Portal 如何解耦聊天运行时与聊天页面。
- 不同业务 Feature 之间如何协作。

## 七、一码双端的实现机制

> 本章回答：
>
> - 如何复用 web 代码并处理平台差异

用一张构建与运行关系图，解释同一份 Web 源码如何最终交付到两个平台。

| 能力          | Web 端         | Desktop 端             |
| ------------- | -------------- | ---------------------- |
| UI 与业务逻辑 | React          | 共用 React             |
| 页面资源加载  | HTTP/HTTPS     | 开发服务器或自定义协议 |
| 页面导航      | Hash Router    | Hash Router            |
| 后端连接      | Web 服务地址   | 桌面端配置的服务地址   |
| 窗口管理      | 浏览器         | Electron 主进程        |
| 麦克风权限    | 浏览器权限机制 | Electron 权限管理      |
| 分发方式      | 静态资源部署   | 桌面应用打包           |

## 八、数据库设计

> 本章回答：
>
> - 输入如何存储、建模和关联

分三个层次展开：

**第一层，数据库物理划分**

说明业务库和观测库为什么分离。

**第二层，Schema 逻辑划分**

说明 `auth`、`app`、`mastra` 各自的数据所有权和维护方式。

**第三层，核心业务实体关系**

使用 ER 图展示：

- 用户与模型配置
- 用户与对话会话
- 会话与知识文档生成任务
- 知识文档与复述会话
- 复述会话、转写片段与评估报告

**Mastra 管理的数据与应用自行管理的数据之间如何建立关联，以及各自以什么数据为准。**（这是引入 AI 框架后非常实际的架构问题）

## 九、关键结构机制

> 本章回答：
>
> - 隔离性、一致性、可靠性的机制设计

这些机制可以采用统一的写作结构：

> 问题场景 → 设计方案 → 实现原理 → 异常情况 → 方案局限

## 十、核心功能的全链路交互时序图

> 本章回答：
>
> - 各个模块如何协同完成业务

1. 游客首次发起对话与工作区创建。
2. AI 对话、工具调用、流式输出与记忆持久化。
3. 知识文档生成、人工审阅与工作流恢复。
4. 语音复述、实时转写、评估与学习进度同步。

画图时注意体现异常分支、可选流程和并行过程
