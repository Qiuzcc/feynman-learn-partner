# Feynman Learn Partner 基础架构设计

2026-12-16 初版 · 2026-12-17 按 Phase 8 实现更新 · [本地调试](../../operations/local-development.md) · [单机自托管](../../operations/self-hosting.md)

**2026-12-17 范围调整**　本轮以 Phase 8 单机自托管收尾。云部署移出本次升级，不再安排 Phase 9。早期文档中的云端设想仅供参考，验收与遗留项见[升级进度](../progress/feynman-learn-partner.md)。

## 目标与选择

将单用户本地应用改为可本地自托管的多用户学习助手。补齐 Mastra Studio 的 Traces、Metrics、Logs 持久化，避免文件数据库限制并发写入。数据库替换不能代替业务并发控制或用户隔离。

- 统一 PostgreSQL，本轮使用 17。不保留双数据库方言。新系统从空库初始化，不保留或导入旧版开发记录和密钥。
- Web 与 Electron 都只调用服务端 API。Desktop 不再打包或启动 Agent，不接触数据库凭据；独立离线运行不是目标。
- 首版采用个人账户、邮箱密码、用户自带模型和搜索密钥（BYOK）。不做团队、共享密钥、付费、OAuth、独立认证服务或 Redis。
- 用 Drizzle ORM + pg 访问业务数据，Drizzle Kit 管理业务及认证迁移。相比手写 SQL，统一类型和迁移；不接管 Mastra 内部表。

## Phase 0 命名边界

- 根包 `feynman-learn-partner`，共享包 `@feynman-learn-partner/contracts`，保留 `agent`、`web`、`desktop` 和官方 `@mastra/*`。
- Desktop 产品名 `Feynman Learn Partner`，观测服务名 `feynman-learn-partner-agent`。开发包沿用现有 `com.example` 前缀，正式签名发布前确认归属域名。
- 本阶段不修改本地工作区目录、远程仓库、历史设计、持久化键或数据库内容。
- Web 的 `mastra-demo.*` 是现存存储协议，不是普通文案。提前替换 `resource-id` 会生成新身份；认证切换后移除客户端身份来源，选中会话按服务和用户隔离。主题、字号和设置路由在客户端阶段独立处理。Electron 改产品名可能改变 userData 路径，打包验证不覆盖旧安装，先记录旧数据位置。

## 部署拓扑

```text
Web / Desktop → HTTP、SSE → Agent 后端（Hono 认证与路由 → 业务服务与 Mastra）
                              ├─ Drizzle + Mastra 业务域 → feynman_app
                              └─ Mastra 观测域          → feynman_observability
```

| 模式 | 应用 | 数据库与入口 |
| --- | --- | --- |
| 开发 | 宿主机运行 Web 和独立 Agent，Studio 仅接隔离测试库 | Docker PostgreSQL，端口仅绑定本机，数据卷持久化 |
| 自托管 | Compose 编排 Web 反向代理和 Agent | 同一 Compose 内的 PostgreSQL，默认不公开数据库端口；配置后 `docker compose up -d --build` |

开发、集成测试与自托管使用相同代码和版本化迁移。开发项目名 `feynman-learn-partner`，测试项目名 `feynman-learn-partner-test`，[自托管](../../operations/self-hosting.md)项目名 `feynman-learn-partner-selfhost`。代理需支持流式响应。Desktop 可配置服务地址，切换服务时隔离登录状态。生产不公开 Studio、管理路由和数据库。开发、集成测试和生产各自使用独立数据库，不共享数据卷。

## 存储边界与生命周期

同一 PostgreSQL 实例内建两个独立 Database，按数据用途而非框架归属拆分。使用独立角色、连接配置、连接池预算和保留策略。共享 CPU、I/O 和实例级恢复边界，不等同于物理隔离；将来可仅切换观测连接到独立实例。

| 连接 | 数据 | 所有权 |
| --- | --- | --- |
| `DATABASE_URL` → `feynman_app` | `auth`：用户、账户、会话、验证记录 | Better Auth Drizzle Adapter；Drizzle Kit 唯一执行迁移 |
| 同上 | `app`：个人设置、模型连接及条目、知识文档 | Drizzle ORM / Kit |
| 同上 | Threads、Messages、Working Memory、Observational Memory、Workflow 快照 | Mastra 官方存储 API 及其初始化机制 |
| `OBSERVABILITY_DATABASE_URL` → `feynman_observability` | Traces / Spans、Metrics、Logs | Mastra 观测域与独立导出器 |

Drizzle 只迁移业务库的 `auth` 和 `app`。Mastra 管理两库各自的 `mastra` Schema。业务库连接池上限为 10，观测库为 5。自托管先等待数据库健康，再执行迁移、初始化框架存储，最后开放业务流量。迁移或业务存储初始化失败会阻止服务就绪。

自托管默认关闭观测。启用后，观测库故障会触发告警和退避重试，离线信号可能丢失，不会改写到业务库。三类信号默认共享 10 GiB，每 5 分钟检查一次，超限后清理至 80%。清理会保护活动记录，无法安全回收时告警。导出器保留上下文和工具正文，只局部遮盖凭据。启用前需完成[观测访问复核](../../operations/observability.md#观测访问复核r02)。

知识文档正文保存在业务库。双库备份、密钥分存、同卷重建与新卷恢复步骤见[自托管手册](../../operations/self-hosting.md)。

## 身份、数据归属与并发

Agent 后端内嵌 Better Auth，使用数据库会话和 HttpOnly Cookie。Web 与 Electron 支持注册、登录、退出、会话恢复与撤销、修改密码和昵称。自托管默认关闭注册，部署者可在容器内交互式初始化首账户。邮箱仅作登录名。

- 服务端从有效会话得到稳定 `userId`，映射为 Mastra `resourceId`。客户端传来的 ID 不能证明归属。读取、写入、删除、生成、恢复任务及工具调用都要验证所属用户；管理入口单独授权。
- `user_settings` 每用户一条；模型连接按 `(user_id, provider_id, base_url)` 唯一；条目按连接和模型标识唯一。组合外键或同等约束保证默认模型、文档与引用对象同属一人。常用查询以用户和排序字段建索引。
- 共享 Agent 定义，不共享请求配置。服务端按用户解析模型、联网搜索与记忆；异步任务保存归属和配置引用，执行时重新核验，不在快照、客户端响应或日志中保存明文密钥。密钥加密入库，加密主密钥与数据库分开保管和备份。
- 不同用户或不同会话可并行；同一会话仅允许一个活动生成任务，明确冲突响应和异常后释放机制。设置使用版本校验，默认模型切换和删除使用事务，文档生成幂等，跨会话记忆按作用域协调。关键一致性不依赖进程内锁。
- 验收同时运行两用户、两模型、不同密钥；交叉访问应被拒绝，流式输出、异步任务、记忆与客户端缓存不得串用。

配置分为服务入口、双库连接、认证密钥与注册开关、凭据加密密钥、观测开关及容量策略。示例文件仅含占位符，不提供用户默认 API Key。

## 里程碑及验收

| 里程碑 | Phase | 交付与放行条件 |
| --- | --- | --- |
| 基础设施 | 0 重命名 | 包名、打包与服务标识一致，冻结安装、类型、测试和构建通过 |
| 基础设施 | 1 数据库 | 开发双库及独立测试环境可重建，重复迁移无破坏，卷持久化可验证 |
| 基础设施 | 2 存储验证 | 通过以上分库、三类信号和故障验证；未通过不切换 |
| 多用户后端 | 3 身份 | 认证闭环、禁用注册、会话撤销、受保护路由和 Desktop 原型验证通过 |
| 多用户后端 | 4 业务层 | 移除全局单例设置，用户归属、加密、事务、知识文档持久化验证通过 |
| 多用户后端 | 5 运行时 | 并行用户和同会话冲突场景符合约束，Workflow 恢复不跨用户 |
| 客户端 | 6 Web / Desktop | 登录、退出、切换账户与服务后缓存隔离；Desktop 不再内置后端 |
| 客户端 | 7 收尾 | 真实 PostgreSQL 测试通过，清除 LibSQL 依赖、旧导入入口和测试夹具 |
| 交付 | 8 自托管 | 干净克隆配置后可一键启动，容器重建和恢复演练成功 |

## 新系统初始化

项目尚未上线。架构升级后使用全新的 PostgreSQL 业务库和观测库，执行迁移后重新注册并配置模型及搜索。旧版开发数据不再保留，无需迁移或回切。自托管的备份和恢复要求适用于新系统。
