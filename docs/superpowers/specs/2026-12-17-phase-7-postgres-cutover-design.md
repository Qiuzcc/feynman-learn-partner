# Phase 7 · PostgreSQL 切换与旧架构清理设计

2026-12-17 · 已确认 · 基线 `main@93e4725`（[PR #8](https://github.com/Qiuzcc/feynman-learn-partner/pull/8)）

[架构与初始化约定](2026-12-16-feynman-learn-partner-architecture-design.md) · [执行计划](../plans/2026-12-17-phase-7-postgres-cutover.md) · [进度与决策 D01–D10](../progress/feynman-learn-partner.md)

## 目标与选择

Phase 6 已让 Web 和 Desktop 使用独立后端。现在根目录 `dev`、`dev:agent` 和 Agent 构建仍指向旧的 Mastra 入口。它加载全局设置和 LibSQL，无法提供客户端依赖的账户契约。Phase 7 让本地开发、构建和回归测试走同一套多用户后端。

切换开发入口后，先对照新旧行为迁移测试，再删除旧代码并完成回归。Phase 8 负责一键自托管和容器交付，Phase 9 负责云部署。

## 全局约束

- 新业务库从空库初始化。旧账户、会话、文档、设置和密钥均不导入。用户重新注册并自行配置模型与搜索。
- PostgreSQL 17 使用独立业务库和观测库。开发端口 5432，自动化仅用测试项目 `feynman-learn-partner-test` 的 `127.0.0.1:5433`，串行运行数据库套件。
- 自动化使用合成账户和回环模型、搜索替身。不得读取开发密钥、写开发库、重置已有卷或调用真实供应商。
- 保留认证、预期用户校验、工作区隔离、执行租约与代次保护。Desktop 仅包含外壳和 Web，不启动后端。
- 不提交数据库、备份、密钥、用户正文或原始日志。未验收前不开放真实写入，不自动合并或部署。

## 7.1 数据初始化

项目处于开发阶段，架构升级后从空库开始。旧版数据保护任务已取消，详见[新系统初始化](2026-12-16-feynman-learn-partner-architecture-design.md#新系统初始化)。

## 7.2 开发入口与构建

| 命令 | 交付行为 |
| --- | --- |
| `pnpm dev:backend`、`pnpm dev:agent` | 根目录加载 `.env`，启动同一 `apps/agent/src/backend/main.ts`，开发模式监听源码变化。保留旧命令兼容性 |
| `pnpm dev` | 启动新后端和 Web，任一进程退出时清理另一进程 |
| `pnpm dev:desktop` | 继续单独启动 Vite 和 Electron，配合 `dev:backend`，不与 `dev` 争用 3000 |
| `pnpm --filter agent start:backend` | 保留通过 tsx 启动源码的单进程入口，由调用者传入环境 |
| `pnpm --filter agent build`、`pnpm --filter agent start` | esbuild 打包后端和工作区 contracts 为 Node ESM，输出 `apps/agent/dist/backend.mjs`。其他 npm 依赖从安装目录解析。由 Node 直接启动产物 |
| `pnpm --filter agent studio:pg` | 仅供隔离验证，继续走 `src/pg-validation` 的 4199 端口。业务服务不暴露 Studio 或通用 Agent 管理接口 |

使用现有 `pnpm db:up`、`pnpm db:migrate` 显式初始化开发库。开发命令不隐式迁移或创建账号。新增本地调试说明，保留已有 `.env`，敏感值只放占位符。开发脚本允许用 `DEV_ENV_FILE` 指定独立配置，默认仍读根目录 `.env`。

| 配置 | 本地约定 |
| --- | --- |
| `POSTGRES_PASSWORD`、`APP_DB_PASSWORD`、`OBSERVABILITY_DB_PASSWORD` | 初次建卷前分别生成。已有卷不自动改密 |
| `DATABASE_URL`、`OBSERVABILITY_DATABASE_URL` | 各自角色连接 `feynman_app`、`feynman_observability`，迁移只针对业务库 |
| `BACKEND_BASE_URL`、`VITE_BACKEND_BASE_URL` | 本地示例均为 `http://127.0.0.1:4111`。后端现绑定 IPv4 回环，要求显式有效的非零监听端口，防止缺省端口变成随机端口。客户端既有远端 HTTPS 校验不变 |
| `BACKEND_ORIGINS` | 本地示例为 `http://127.0.0.1:4111,http://localhost:3000,http://127.0.0.1:3000,app://mastra-shell`，按来源精确放行 |
| `BACKEND_REGISTRATION_OPEN` | 显式 `true` 或 `false`。首次本机注册用 `true`，关闭后已有账户仍可登录 |
| `BACKEND_SECRET`、`BACKEND_ENCRYPTION_KEY` | 前者用 `openssl rand -hex 32`，后者用 `openssl rand -base64 32` 生成，分开持久保管。后者须为 32 字节的规范 Base64，重启不得自动轮换 |
| 观测 | 沿用 D02–D04，三信号共享 10 GiB，每 5 分钟检查，超限清至 80%。故障降级，禁止写回业务库 |

启动失败只报告阶段和可定位的配置项名，进程非零退出，避免打印连接串、密钥、原始异常或环境快照。服务可用以匿名 `GET /auth/get-session` 返回 200 和 JSON `null` 为准，另以真实注册和配置读写验证业务库。客户端只能获得公开服务地址。

## 7.3 测试迁移与行为对照

数据库无关的校验、转换和工具逻辑留在 Vitest。持久化、并发及用户隔离进入串行 `node:test` 套件，复用 `backend/fixture.ts`、`providers.ts` 和 `db/test-postgres.ts`。每次生成独立标识，关闭服务、连接与替身，仅清理本轮数据。

| 旧覆盖 | 新验收点 |
| --- | --- |
| 会话、记忆、编辑、分支 | 持久化重启、排他分页、标题状态、分支只含前缀、编辑后记忆重建、失败清理及跨用户拒绝 |
| 设置、模型、搜索 | 版本冲突、请求级模型选择、保存与轮换密钥、无默认模型、用户无搜索配置时不读取进程密钥 |
| 文档、Workflow | 列表排序、收藏、访问、修改、删除、保存幂等、锚点、暂停后重启、用户隔离和失败终态 |
| 观测与启动 | 双库隔离、三信号、脱敏、清理与断连恢复。旧按条数清理、旧标题迁移和环境导入仅属退休行为 |

每个旧测试文件记录保留、迁移或退役及对应依据。混合文件按用例拆分，包括通过仓储间接建库的工具测试。新覆盖通过后才能删除旧用例。旧行为若仍属产品契约但新后端不满足，先补失败测试并修复。

## 7.4 清理边界

删除旧默认入口、旧路由和全局仓储、环境导入、历史回填、LibSQL 专属维护和测试夹具。移除 Agent 对 `@libsql/client`、`@mastra/libsql` 的直接依赖并由 pnpm 更新锁文件。检查安装后依赖图，区分可选 peer 声明和实际安装路径。

按导入链和使用的导出逐项处理。保留后端复用的 Agent、模型工厂、工具、Workflow、上下文、编辑、记忆维护、设置类型和错误类型。保留 PG 存储、容量治理及身份模块。旧目录中被复用的代码无需整目录搬迁。

## 7.5 验收与放行

| 证据 | 通过条件 |
| --- | --- |
| 切换前后对照 | 基线独立后端 20/20。保留原业务断言，新增迁移清单可追溯，类型、构建、单元、双库、Mastra PG、认证、独立后端全部通过 |
| 启动和交付 | 验证开发命令、编译产物、身份冒烟与 Web / Desktop V1–V6。桌面离线重连、服务隔离、打包无后端通过，记录平台及替身边界 |
| R01 / R02 | 正式切换前记录 10 GiB 实载、超时和业务影响。正式启用观测前复核脱敏样本与访问范围。缺证据时明确阻塞对应放行，不以缩小阈值或本地测试替代 |
| #7 M2 | 本地启动拒绝缺省端口并测试通过后记录本地结论。Phase 8 仍需验证反代与外部地址 |

分开记录代码验收、空库初始化和部署状态。任何未通过的项目保留责任阶段和复验方法，禁止将未运行项记为通过。
