# 可插拔线上异常观测实现计划

> **面向代理式工作者**　使用 superpowers:executing-plans 在当前 worktree 内按顺序执行，按复选框记录进度。设计已确认。复选框记录本地交付进度，具体验收范围及未验项见[运行手册](../../operations/production-observability.md#本次本地验收记录)。

**目标**　让 Web、Electron、Node.js 按部署方和用户的选择启用阿里云遥测，能从一次失败请求定位业务阶段，关停或故障时业务保持可用。

**架构**　入口解析配置并持有空实现或一个平台适配器，业务模块只报告安全摘要和操作终态。两个客户端独立采集，允许的 HTTP 请求通过 W3C Trace Context 关联 Hono。三端共享采集边界和关联口径，按同一份计划分阶段交付，各阶段可独立关闭。

**技术栈**　Node.js 24、pnpm 11.28.5、TypeScript、Hono、React、Vite、Electron 45.7.0、Caddy、Docker Compose、Vitest、node:test、Playwright。

**规格**　实施前阅读[线上异常观测与排查设计](../specs/2026-12-22-production-observability-design.md)。基线为 `main@6fffdf1`，工作分支 `feat/production-observability`。不继续选型 PoC。

## 全局约束

- 从本 worktree 根目录执行。遵循 `AGENTS.md`、`apps/web/AGENTS.md` 和 [Web 架构](../../../apps/web/ARCHITECTURE.md)。默认当前会话 Inline Execution，不新开 worktree。路径记号 `A=apps/agent/src`、`O=apps/agent/src/observability`、`R=apps/agent/src/api/routes`、`I=apps/agent/tests/integration/api`、`W=apps/web/src`、`D=apps/desktop/electron`。`+` 表示新增，花括号列出同目录文件，实际 Git 路径需展开。
- 同步 main 的 PR #30 后，[应用入口](../../../apps/web/src/main.tsx) 和 [Testing Library](../../../apps/web/src/test/setup.ts) 默认开启 StrictMode。Task 11–13、15–17 保留根级严格模式和公共测试配置，覆盖开发重放与真实卸载。遵守注册表和 Scope 的现行所有权。允许读取取消重试，写入与计费按用户动作计数，禁止为通过测试关闭严格模式。
- 已批准的 L3 范围为三个入口、应用内安全接口、空实现与原生 SDK、可选配置、受限 preload、请求关联、告警及回退。业务层不读取环境变量或依赖 SDK。保持鉴权、额度、数据库、RPC 与 WebSocket 消息契约、沙箱和现有架构规则。无新共享包、通用 IPC、遥测 API、持久化表、AI 插桩或 Sentry 双写。超出这些边界的变更另行决策，不放宽安全条件。
- `DEPLOYMENT_MODE=dev|selfhost|cloud` 对应 `local|prod|prod`。部署入口决定目标。`TELEMETRY_ENABLED` 与本端 `RUM_WEB_ENABLED`、`RUM_ELECTRON_ENABLED` 或 `BACKEND_APM_ENABLED` 必须同时为真，缺省关闭。云生产在独立发布配置显式开启，通用模板全关。`BACKEND_OBSERVABILITY_ENABLED` 保持既有语义。关闭时不加载 SDK、不补发、不注入追踪头、无遥测出站。各端仅有自己的配置。
- 模式只由入口确定，不推断域名、`NODE_ENV` 或打包状态。冲突关闭，环境变量只认字面 `true`、`false`，JSON 只认真布尔值。Web 与桌面各读自己的 `RUM_WEB_ENDPOINT` 或 `RUM_ELECTRON_ENDPOINT`，均有 `RUM_SESSION_PERCENT=100`、`RUM_TRACE_PERCENT=10` 的初始建议。Agent 独读 `ARMS_APP_NAME`、`ARMS_REGION_ID`、`ARMS_WORKSPACE`、`ARMS_LICENSE_KEY`、`ARMS_NETWORK_STRATEGY=auto|public`（默认 auto）和 `APM_ROOT_TRACE_PERCENT=5`。百分比只接受有限的 0–100，缺省值仅在未提供时使用，非法关闭，显式零保留。资源属性包含 `deployment_mode`、派生环境、应用和本端构建版本。
- 服务端共享 `beginOperation(operation, context) → {mark(stage), finish(result)}`。业务终态为 `succeeded|failed|cancelled|interrupted|rejected`。Task 6 起增加 `issue(value)`。仅传不可追溯身份的分类和受控原因，排障 UUID 只进明细。客户端共享 `reportError(summary)`，绝不接受原始 Error。所有测试对照 `docs/superpowers/specs/2026-12-22-production-observability-design.md`。
- 锁定 `@arms/rum-browser@0.1.21`、`@arms/rum-electron@0.0.10-beta.2`、`@loongsuite/cms_node_sdk@1.0.13`。在拥有依赖的任务更新对应 manifest 和 `pnpm-lock.yaml`，不绕过供应链或 peer 校验。任一 SDK 无法保证出端安全时停用相应采集器并在运行手册记录缺口，禁止将不安全默认值作为降级。
- 规格第 6 节的禁止字段同样覆盖自动采集、公共上下文、堆栈、日志、测试快照、构建包和告警。测试只用虚构的地址与标记。禁止读取 `.env.rum-poc.local`、真实云凭据，禁止真实上报、远程告警、生产部署与修改控制台。云端检查项以运行手册交付。遥测验收限回环或替身，外部控制台配置和发布均由部署方另行决定。
- 开始实施时核对 `git status -sb`、`node --version`、`pnpm --version`，用 `pnpm install --frozen-lockfile` 准备依赖，记录 `pnpm typecheck` 和 `pnpm test` 基线。集成测试前运行 `pnpm db:test:up`，仅使用 `apps/agent/tests/helpers/postgres.ts` 核验的 `feynman-learn-partner-test`、`127.0.0.1:5433`，串行执行。缺依赖、数据库未就绪、沙箱或工具失败不算红灯。不要停止用户原有服务。
- 每项先加行为断言，运行指定命令看到预期红灯，再实现并重跑同一命令。示例中的输入名为本任务测试夹具，断言使用 Vitest 或 node:assert/strict 等价写法。涉及 Web 依赖时另跑 `pnpm --filter web check:deps` 和 `pnpm --filter web lint`，逐项运行受影响包的 `pnpm --filter <包名> typecheck`，预期退出 0。手审依赖边界、敏感数据和差异，记录已有失败。
- 仅在执行完整计划时每项单独提交。将当前任务变更的实际文件路径和本计划放入 shell 数组 `task_files`，若首次执行时规格和引用仍未纳入版本控制，先核对内容和授权范围，再随计划纳入已确认设计与其引用的历史调研 `docs/阿里云 RUM 计费与 Sentry SDK 兼容性调研.md`。用 `git add -- "${task_files[@]}"`，检查 `git diff --cached --check` 与 `git diff --cached --stat`，确认暂存区只有本项后再提交，不改动他人已暂存内容。存在混合修改时按块隔离，禁止全量暂存、上传凭据或推送。勾选步骤与提交同步记录。

## 审查重点

1. 宿主机残留官方变量或 Web 配置返回旧 HTML，默认自托管仍然零上报。见 Task 1、10、11。
2. 同一文档在保存、工作流完成、重启恢复中反复出现，只有真正提交的状态变更计一次。见 Task 8。
3. 返回 200 后发生公共额度拒绝、断流和收尾异常，保留首个确定原因，避免重复计数。见 Task 7、16。
4. StrictMode 重放时 SDK 仍在加载，同一授权只启动一次。撤销或切换身份后，旧实例不能重新开始发送。见 Task 11–15、17。
5. 桌面开发窗口、扩展和外部页面共享进程时，只有允许的顶层窗口可取得配置，桥接失败无浏览器回退。见 Task 14、15、17。

## 文件与交付顺序

每行对应独立提交。先保证数据不出界，再挂载采集入口。Task 1–5 建立可关闭的服务端基础，6–9 补业务信号，10–13 交付浏览器，14–16 接通桌面与用户排障，17–18 完成离线验收和运维交接。清单列出生产文件和测试文件的职责，任务正文再给出局部接口与运行命令。

1. **隔离开发启动与部署配置**　`scripts/+telemetry-env.mjs`、`scripts/+telemetry-env.test.mjs`、`package.json`、`.env.example`、`docker/selfhost/{environment.sh,.env.example}`、`docker/production/.env.example`、`docker/selfhost/tests/entrypoint.test.mjs`
2. **服务端空实现与操作契约**　`A/config/+apm.ts`、`A/config/+apm.test.ts`、`O/+telemetry.ts`、`O/+operation.ts`、`O/+operation.test.ts`
3. **Node 原生探针和安全指标映射**　`apps/agent/package.json`、`pnpm-lock.yaml`、`O/+arms.ts`、`O/+signals.ts`、`O/+arms.test.ts`、`O/+signals.test.ts`、`O/telemetry.ts`、`O/operation.ts`
4. **Agent 启动、退出及构建产物**　`O/+bootstrap.ts`、`O/+bootstrap.test.ts`、`A/main.ts`、`A/api/server.ts`、`apps/agent/{package.json,dev/backend.ts,scripts/build-backend.mjs,scripts/dev-backend.mjs}`、`docker/selfhost/agent.Dockerfile`、`apps/agent/tests/helpers/entry-probe.ts`、`apps/agent/tests/smoke/backend-built.smoke.ts`
5. **HTTP 请求关联、来源与响应编号**　`A/api/+http-telemetry.ts`、`A/api/+http-telemetry.test.ts`、`A/api/server.ts`、`O/arms.ts`、`I/+http-telemetry.integration.ts`、`O/signals.ts`
6. **游客能力、额度和清理批次**　`R/guest.routes.ts`、`A/api/server.ts`、`A/services/guest/{errors,cleanup}.ts`、`O/+public-issue.ts`、`O/+public-issue.test.ts`、`I/{guest-access,guest-cleanup}.integration.ts`、`O/{telemetry,operation,signals}.ts`
7. **聊天流首文本与唯一终态**　`R/chat.ts`、`A/api/server.ts`、`O/+chat-operation.ts`、`O/+chat-operation.test.ts`、`I/{guest-chat,chat}.integration.ts`
8. **文档保存、工作流和重启恢复**　`A/services/document/{documents,workflow}.ts`、`A/runtime/mastra.ts`、`A/api/server.ts`、`R/workflows.ts`、`O/+document-operation.ts`、`O/+document-operation.test.ts`、`I/{workflow,guest-documents}.integration.ts`
9. **复述录音与评估独立计量**　`R/{retelling-stream,retellings}.ts`、`A/api/server.ts`、`A/services/retelling/{reports,assessment}.ts`、`R/retelling-stream.test.ts`、`I/{retelling-stream,retelling-reports,guest-speech}.integration.ts`
10. **同一镜像交付各部署的公开配置**　`compose.yaml`、`compose.production.yaml`、`docker/selfhost/{web.Dockerfile,start-web.sh,Caddyfile}`、`docker/selfhost/tests/{compose,entrypoint,images,proxy}.test.mjs`、`docker/production/{plan.mjs,plan.test.mjs,production.test.mjs}`、`apps/web/vite.config.ts`
11. **客户端契约、配置验证与平台选择**　`apps/web/vite.config.ts`、`apps/web/ARCHITECTURE.md`、`W/lib/+telemetry.ts`、`W/app/telemetry/{+config,+config.test,+runtime,+runtime.test}.ts`
12. **用户授权、工作区切换与撤销**　`W/app/{app,app-sidebar,app-sidebar.test}.tsx`、`W/app/workspace/workspace-gate.tsx`、`W/app/telemetry/{+provider,+provider.test,+consent}.tsx`、`W/app/telemetry/runtime.ts`、`W/main.tsx`、`W/app/telemetry/runtime.test.ts`
13. **浏览器原生 RUM、路由与 React 错误**　`apps/web/package.json`、`pnpm-lock.yaml`、`W/main.tsx`、`W/app/router.tsx`、`W/app/telemetry/{+browser,+browser.test,+errors,+errors.test}.ts`、`W/lib/{+rum-policy,+rum-policy.test}.ts`、`apps/web/ARCHITECTURE.md`、`W/app/app.tsx`
14. **桌面打包配置、主进程授权和受限桥**　`apps/desktop/package.json`、`pnpm-lock.yaml`、`apps/desktop/scripts/{package,build-main,package-resources,+rum-config,+rum-config.test}.mjs`、`apps/desktop/electron-builder.yml`、`D/{main,preload,service,+telemetry,+telemetry.test}.ts`
15. **桌面渲染端与 Web 构建互斥**　`W/main.tsx`、`W/app/telemetry/{+electron,+electron.test}.ts`、`W/+diagnostics.d.ts`、`apps/web/vite.config.ts`、`apps/web/ARCHITECTURE.md`、`apps/desktop/scripts/package-resources.mjs`
16. **失败提示与单次请求排障编号**　`W/lib/http/{request,+request-diagnostics.test,workspace-fetch}.ts`、`W/lib/telemetry.ts`、`W/app/telemetry/provider.tsx`、`W/features/chat/runtime/{chat-transport,chat-transport.test}.ts`、`W/features/chat/runtime/{conversation-runtime-slot,conversation-runtime-slot.test,chat-runtime-integration.test}.tsx`、`W/features/chat/components/{assistant,assistant.test}.tsx`
17. **跨端离线验收与私有 Source Map**　`scripts/{+telemetry-smoke,+telemetry-smoke.test,+private-maps}.mjs`、`apps/web/scripts/+telemetry.browser.mjs`、`apps/agent/tests/smoke/+telemetry.smoke.mjs`、`apps/desktop/scripts/+telemetry.smoke.mjs`、`apps/web/vite.config.ts`、`apps/desktop/scripts/{build-main,package-resources}.mjs`、`apps/desktop/electron-builder.yml`、`apps/agent/scripts/build-backend.mjs`、`docker/selfhost/{web,agent}.Dockerfile`、`.gitignore`、`docker/production/{plan.mjs,plan.test.mjs}`
18. **上线门槛、告警样例与独立回退**　`docs/operations/+production-observability.md`、`README.md`、`scripts/+telemetry-runbook.test.mjs`

**规格覆盖**　决策和 PoC 证据见规格第 1–2 节。第 3 节由 Task 2–4、11–15 落实，第 4 节由 Task 5、7–9、13–16 落实，第 5 节由 Task 2–9 落实，第 6 节贯穿各适配器并在 Task 17 复核，第 7 节由 Task 1–4、10–15 落实，第 8–9 节在 Task 17–18 交付。

---

### Task 1：隔离开发启动与部署配置

**文件**

- 新增　`scripts/telemetry-env.mjs`、`scripts/telemetry-env.test.mjs`
- 修改　`package.json`、`.env.example`、`docker/selfhost/environment.sh`、`docker/selfhost/.env.example`、`docker/production/.env.example`、`docker/selfhost/tests/entrypoint.test.mjs`

**接口**

- 前置　无前置任务。使用现有开发命令、DEV_ENV_FILE 与自托管环境清理规则。
- 产出　`selectDevEnv(role: 'agent'|'web'|'desktop'|'maintenance', env: NodeJS.ProcessEnv): NodeJS.ProcessEnv`（脚本用 JSDoc）。只返回角色需要的键。三个模板只放空端点、关闭示例和采样注释。

- [x] **步骤 1　编写失败测试**　在本项列出的测试文件中加入以下用例和断言。

  - `devIsolation → assert.equal(web.ARMS_LICENSE_KEY, undefined)`
  - `selfhostShell → assert.equal(child.TELEMETRY_ENABLED, undefined)`
  - `conflict → assert.equal(result.TELEMETRY_ENABLED, 'false')`

- [x] **步骤 2　确认失败**　运行 `node --test scripts/telemetry-env.test.mjs scripts/env-init.test.mjs docker/selfhost/tests/entrypoint.test.mjs`，预期现有开发脚本透传环境，自托管脚本未清掉外部遥测变量。

- [x] **步骤 3　按进程传递配置**　保留 `DEV_ENV_FILE`、开发子进程退出和信号语义。用受限启动器读取 dotenv，按角色构造环境。Web 和桌面保留各自开发工具、地址及公开参数。数据库命令、迁移、Studio 不转发 APM 授权。仅传给实际 Agent 服务进程。

- [x] **步骤 4　隔离自托管环境**　开发入口绑定 dev。冲突时只关遥测。自托管沿用 `SELFHOST_MODE=1` 校验，清除宿主机中的本计划新增变量后再由 Compose 读文件。给 `TELEMETRY_ENABLED`、三端开关、端点、区域、工作空间、应用名、网络方式和采样率逐一写隔离用例。

- [x] **步骤 5　验证通过**　重跑 `node --test scripts/telemetry-env.test.mjs scripts/env-init.test.mjs docker/selfhost/tests/entrypoint.test.mjs`。原开发端口、桌面联启及自托管变量隔离用例通过，子进程和 stdout 均不泄露测试密钥。

- [x] **步骤 6　检查并提交**　按全局约束核对本项差异后执行 `git commit -m "feat(config): 隔离遥测配置与开发进程环境"`。

### Task 2：服务端空实现与操作契约

**文件**

- 新增　`apps/agent/src/config/apm.ts`、`apps/agent/src/config/apm.test.ts`、`apps/agent/src/observability/telemetry.ts`、`apps/agent/src/observability/operation.ts`、`apps/agent/src/observability/operation.test.ts`

**接口**

- 前置　Task 1。使用 Task 1 选择的 Agent 环境，既有 Mastra 观测配置独立保留。
- 产出　`readApmConfig(env: NodeJS.ProcessEnv): ApmConfig | null`。`Telemetry.beginOperation(operation: Operation, context: OperationContext): OperationHandle`。`mark(stage: Stage): void`、`finish(result: Result): void`、`Telemetry.shutdown(): Promise<void>`。`createTelemetry(sink: SignalSink): Telemetry` 与 `noopTelemetry: Telemetry`，Sink 仅接收投影后的计数、耗时和终态。

- [x] **步骤 1　编写失败测试**　在本项列出的测试文件中加入以下用例和断言。

  - `offWithoutKeys → expect(readApmConfig({})).toBeNull()`
  - `invalidPercent → expect([NaN,-1,101].map(parsePercent)).toEqual([null,null,null])`
  - `settleTwice → expect(sink.completed).toHaveLength(1)`
  - `throwingSink → expect(() => handle.finish(failure)).not.toThrow()`

- [x] **步骤 2　确认失败**　运行 `pnpm --filter agent exec vitest run src/config/apm.test.ts src/observability/operation.test.ts`，预期缺少配置和无副作用记录器。

- [x] **步骤 3　校验服务端开关**　先判模式及开关，再校验四项 ARMS 必填值、网络方式及根采样。缺省 5%，显式 0 保留。禁止警告回显值。表测总关子开、有键无开关、非法布尔、云生产无配置以及 Mastra 开关的独立组合。

- [x] **步骤 4　定义幂等操作句柄**　定义操作枚举 `guest.status|guest.create|guest.cleanup|chat.stream|document.generate|retelling.stream|retelling.assess`。上下文仅有身份种类、可选请求号、操作号及恢复标志。阶段限定接入、生成、首文本、保存、封存、评估和清理。结果仅有规格 5.1 五种终态和受控原因。用单调时钟，经一次性结算器发出，空实现不计时、不分配 ID。

- [x] **步骤 5　验证通过**　重跑 `pnpm --filter agent exec vitest run src/config/apm.test.ts src/observability/operation.test.ts`。并发句柄互相独立，重复终态和异常 Sink 不影响调用者。没有任何云端 SDK 导入。

- [x] **步骤 6　检查并提交**　按全局约束核对本项差异后执行 `git commit -m "feat(agent): 定义可关闭的操作观测接口"`。

### Task 3：Node 原生探针和安全指标映射

**文件**

- 新增　`apps/agent/src/observability/arms.ts`、`apps/agent/src/observability/signals.ts`、`apps/agent/src/observability/arms.test.ts`、`apps/agent/src/observability/signals.test.ts`
- 修改　`apps/agent/package.json`、`pnpm-lock.yaml`、`apps/agent/src/observability/telemetry.ts`、`apps/agent/src/observability/operation.ts`

**接口**

- 前置　Task 2。使用 readApmConfig(env)、createTelemetry(sink)、noopTelemetry。
- 产出　`createArmsTelemetry(config: ApmConfig): Promise<Telemetry>` 实现 Task 2 接口。`createSignalSink(sdk: NodeSDK): SignalSink`。新增 `Telemetry.http: HttpObserver`，方法 `run<T>(input: SafeHttp, next: () => Promise<T>): Promise<T>` 与 `complete(status: number, code?: FailureCode): void`，空实现直接调用 next。`SafeHttp` 仅含方法、模板、请求号和校验过的父上下文。

- [x] **步骤 1　编写失败测试**　在本项列出的测试文件中加入以下用例和断言。

  - `forbiddenData → expect(exported).not.toContain('PRIVATE_TEST_SENTINEL')`
  - `unsampled → expect(meter.count('flp.operation.total')).toBe(1)`
  - `zeroRoot → expect(rootSampled).toBe(false)`
  - `sinkFailure → expect(next).toHaveBeenCalledTimes(1)`

- [x] **步骤 2　确认失败**　运行 `pnpm --filter agent exec vitest run src/observability/arms.test.ts src/observability/signals.test.ts`，预期无 SDK 装配且安全指标映射缺失。

- [x] **步骤 3　限制自动插桩**　在 agent 固定安装 Node SDK。按锁定版类型适配，不访问私有字段。`remoteConfig.mode=local`，GenAI 正文关闭，显式禁用 AI、SQL、第三方出站、业务日志和未批准插件。缺乏安全过滤的自动 HTTP 插桩统一关停，由 Task 5 的 Hono 边界通过 SDK 创建 SERVER Span。只保留一条路径。若直接使用 OpenTelemetry API，应在 agent 显式声明与锁定 SDK 兼容的 `@opentelemetry/api`，禁止依赖隐式传递安装。

- [x] **步骤 4　映射六类指标**　按规格 5.3 将 `flp.operation.total`、`flp.operation.duration`、`flp.chat.first_text`、`flp.failure.total`、`flp.public.issue`、`flp.telemetry.dropped` 映射到 Meter。请求号只放 Span，禁止指标标签带 ID。父决定优先，根按百分比，设置本地有界队列及过载丢弃。已结束 Span 不追加事件，另起受控业务 Span。

- [x] **步骤 5　核验最终出站字段**　用假导出器检查序列化后的所有通道，包含 SDK 自身诊断、异常和元数据。只记录固定码重建的异常，测试堆栈含绝对路径、查询串和嵌套 cause 的输入。不能隔离的信号关闭并记缺口。

- [x] **步骤 6　验证通过**　重跑 `pnpm --filter agent exec vitest run src/observability/arms.test.ts src/observability/signals.test.ts`。六类信号映射正确，关闭详细追踪时操作计数仍准确。不发真实网络请求，无重复 SERVER Span。

- [x] **步骤 7　检查并提交**　按全局约束核对本项差异后执行 `git commit -m "feat(agent): 接入受限的阿里云探针与业务指标"`。

### Task 4：Agent 启动、退出及构建产物

**文件**

- 新增　`apps/agent/src/observability/bootstrap.ts`、`apps/agent/src/observability/bootstrap.test.ts`
- 修改　`apps/agent/src/main.ts`、`apps/agent/src/api/server.ts`、`apps/agent/package.json`、`apps/agent/dev/backend.ts`、`apps/agent/scripts/build-backend.mjs`、`apps/agent/scripts/dev-backend.mjs`、`docker/selfhost/agent.Dockerfile`、`apps/agent/tests/helpers/entry-probe.ts`、`apps/agent/tests/smoke/backend-built.smoke.ts`

**接口**

- 前置　Task 3。使用 readApmConfig(env)、createArmsTelemetry(config)、noopTelemetry。
- 产出　`bootService(env: NodeJS.ProcessEnv, load: (telemetry: Telemetry) => Promise<void>): Promise<void>`。`BackendOptions.telemetry?: Telemetry`，传入 `main` 和 `runBackendCli` 的启动选项。将 `runBackendCli(options?: StartupOptions): Promise<void>` 改为返回原有启动 Promise，沿用错误转换，确保启动器能等待服务退出再释放探针。

- [x] **步骤 1　编写失败测试**　在本项列出的测试文件中加入以下用例和断言。

  - `closed → expect(importedProbeModules).toEqual([])`
  - `enabled → expect(order).toEqual(['loader','sdk','backend'])`
  - `loaderFailure → expect(load).toHaveBeenCalledTimes(1)`
  - `slowShutdown → expect(elapsedMs).toBeLessThanOrEqual(2000)`

- [x] **步骤 2　确认失败**　运行 `pnpm --filter agent exec vitest run src/observability/bootstrap.test.ts`，预期当前 ESM 入口先静态导入业务模块，无法实现预加载和空实现分流。

- [x] **步骤 3　隔离 ESM 入口**　构建时将 bootstrap 设为独立入口，保持 backend 为外部动态引用，避免被 esbuild 合并。生成 `dist/bootstrap.mjs`，在任何后端导入前判断总开关与必要参数。启用才注册 `@loongsuite/cms_node_sdk/import-hooks` 的 ESM 钩子并程序化初始化，禁止叠加 register。先预检入口能解析，若钩子不能安全注册，在加载业务前走未插桩路径。捕获范围限初始化，业务失败不得重跑。

- [x] **步骤 4　接入生命周期**　动态导入 `backend.mjs` 后显式调用原 CLI，注意原有 `import.meta.url` 入口判断。开发路径保留 API 文档和 cookiePrefix。容器入口用只检查开关的启动分支，禁用直接 exec 原后端命令，迁移与恢复入口不改。SIGINT、SIGTERM、启动失败各释放一次，业务资源先关，探针排空最多 2 秒后允许退出。

- [x] **步骤 5　更新构建与启动检查**　更新启动命令和产物 build-id 输入，覆盖 bootstrap、backend、依赖锁与既有迁移输入。构建测试使用隔离数据库，补原命令和新入口的启动退出探针。SDK 初始化只允许一次固定码警告，不等待上报网络可达。

- [x] **步骤 6　验证通过**　重跑 `pnpm --filter agent exec vitest run src/observability/bootstrap.test.ts`。测试通过，另跑 `pnpm --filter agent smoke:built`，看到 Built backend passed。检查进程确实退出，关闭分支没有 loader、后台心跳或 SDK 文件加载。

- [x] **步骤 7　检查并提交**　按全局约束核对本项差异后执行 `git commit -m "feat(agent): 隔离遥测预加载与服务生命周期"`。

### Task 5：HTTP 请求关联、来源与响应编号

**文件**

- 新增　`apps/agent/src/api/http-telemetry.ts`、`apps/agent/src/api/http-telemetry.test.ts`、`apps/agent/tests/integration/api/http-telemetry.integration.ts`
- 修改　`apps/agent/src/api/server.ts`、`apps/agent/src/observability/arms.ts`、`apps/agent/src/observability/signals.ts`

**接口**

- 前置　Task 4。使用 BackendOptions.telemetry、Telemetry.http.run(input, next)、complete(status, code?)。
- 产出　`httpTelemetry(telemetry: Telemetry): MiddlewareHandler`，`safeRoute(method: string, pathname: string): string | null`，`requestContext(request: Request): OperationContext`。按原始 Request 的 WeakMap 或等价请求作用域保存安全关联，流创建时显式捕获。

- [x] **步骤 1　编写失败测试**　在本项列出的测试文件中加入以下用例和断言。

  - `parent → assert.equal(serverSpan.traceId, suppliedTraceId)`
  - `spoofedId → assert.notEqual(responseId, suppliedId)`
  - `preflight → assert.equal(spans.length, 0)`
  - `stream → assert.equal(await response.text(), expectedFrames)`

- [x] **步骤 2　确认失败**　运行 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/http-telemetry.integration.ts`，预期缺少安全关联头与受控服务端 Span。

- [x] **步骤 3　校验传播上下文**　在既有 CORS 和来源检查边界接入 Task 3 的唯一 HTTP 记录路径，保留凭据与 Origin 限制。对允许来源暴露 `X-Request-Id`，验证 `traceparent` 与身份头同用。解析标准 W3C 父上下文，拒绝全零、重复、非法、超长值，拒绝时开本地根。

- [x] **步骤 4　生成请求号并记录状态**　启用后每个业务尝试生成 UUID，忽略外部同名值。仅记录模板和状态，健康、认证、敏感设置、OPTIONS 排除明细。路由返回的 500 和抛错都只结算一次，避免重复 next、读流或修改主体。关闭时响应不新增排障头。 认证和密钥设置仅保留无标识的结果计数，预期 401 与参数拒绝独立于 5xx。

- [x] **步骤 5　验证通过**　重跑 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/http-telemetry.integration.ts`。另跑 `pnpm --filter agent exec vitest run src/api/http-telemetry.test.ts` 通过。覆盖桌面、浏览器、恶意来源、并发、无效父头和旧客户端，预检不会生成应用 Span。

- [x] **步骤 6　检查并提交**　按全局约束核对本项差异后执行 `git commit -m "feat(api): 关联可信业务请求与服务端链路"`。

### Task 6：游客能力、额度和清理批次

**文件**

- 新增　`apps/agent/src/observability/public-issue.ts`、`apps/agent/src/observability/public-issue.test.ts`
- 修改　`apps/agent/src/api/routes/guest.routes.ts`、`apps/agent/src/api/server.ts`、`apps/agent/src/services/guest/errors.ts`、`apps/agent/src/services/guest/cleanup.ts`、`apps/agent/tests/integration/api/guest-access.integration.ts`、`apps/agent/tests/integration/api/guest-cleanup.integration.ts`、`apps/agent/src/observability/telemetry.ts`、`apps/agent/src/observability/operation.ts`、`apps/agent/src/observability/signals.ts`

**接口**

- 前置　Task 2、5。使用 requestContext(request)、Telemetry.beginOperation(operation, context)。
- 产出　`classifyPublicIssue(input: unknown): PublicIssue | null` 投影契约字段。为 `OperationHandle` 增加 `issue(value: PublicIssue): void`，清理结果可传非负整数 `deletedCount`，只作为数值。`createGuestCleanup` 末参数可选传入 `Telemetry`。

- [x] **步骤 1　编写失败测试**　在本项列出的测试文件中加入以下用例和断言。

  - `preflightDenied → assert.deepEqual(operations,["guest.status"])`
  - `noSession → assert.equal(actor,"unknown")`
  - `quota → expect([user,global].map(issue => issue.outcome)).toEqual(["rejected","rejected"])`
  - `sharedSweep → assert.equal(batchSignals.length,1)`

- [x] **步骤 2　确认失败**　运行 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/guest-access.integration.ts tests/integration/api/guest-cleanup.integration.ts`，预期预检、建号与清理未产生可区分的信号。

- [x] **步骤 3　分类游客与公共服务原因**　通过 `GuestRouteDeps.telemetry?: Telemetry` 传入记录器。由认证结果映射 `anonymous|member|unknown`。在 `/public-services/status`、`/guest-sessions` 的结果转换前分别结算。表测 `model|search|speech`、`user|global`。403 不可用与 429 耗尽或限流记拒绝，503 繁忙记失败，409 身份变化单列，未知异常归安全码。

- [x] **步骤 4　按清理批次结算**　只在实际 sweep 内计批次，覆盖空批次、部分删除失败、停止和数据库失败，保留已有 pending 去重及重试。对同一操作同一问题去重。复用任务 2、3 的空实现、投影和 Meter，验证业务返回值与用量不变。

- [x] **步骤 5　验证通过**　重跑 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/guest-access.integration.ts tests/integration/api/guest-cleanup.integration.ts`。另跑 `pnpm --filter agent exec vitest run src/observability/public-issue.test.ts` 通过。批次无身份标识，预检和建号均不计入聊天。

- [x] **步骤 6　检查并提交**　按全局约束核对本项差异后执行 `git commit -m "feat(agent): 区分游客预检与公共服务结果"`。

### Task 7：聊天流首文本与唯一终态

**文件**

- 新增　`apps/agent/src/observability/chat-operation.ts`、`apps/agent/src/observability/chat-operation.test.ts`
- 修改　`apps/agent/src/api/routes/chat.ts`、`apps/agent/src/api/server.ts`、`apps/agent/tests/integration/api/guest-chat.integration.ts`、`apps/agent/tests/integration/api/chat.integration.ts`

**接口**

- 前置　Task 5、6。使用 requestContext(request)、classifyPublicIssue(input)、OperationHandle。
- 产出　`observeChat(handle: OperationHandle): ChatObserver` 提供 `firstText(): void`、`note(reason: ChatReason): void`、`settle(): void`。通过 `mark('first_text')` 触发首文本耗时。仅传事件种类和固定原因。沿用 `OperationHandle.issue(value: PublicIssue): void`。

- [x] **步骤 1　编写失败测试**　在本项列出的测试文件中加入以下用例和断言。

  - `stream200 → expect([status,outcomes]).toEqual([200,["failed"]])`
  - `quotaThenError → expect(outcomes).toEqual(["rejected"])`
  - `failedThenAbort → expect(outcomes).toEqual(["failed"])`
  - `emptyStream → expect(firstTextMs).toEqual([])`
  - `searchFallback → expect([issues.length,outcome]).toEqual([1,"succeeded"])`

- [x] **步骤 2　确认失败**　运行 `pnpm --filter agent exec vitest run src/observability/chat-operation.test.ts`，预期缺少收敛多个异步结束路径的观察器。

- [x] **步骤 3　观察建流和文本阶段**　通过 `mountChat` 依赖传入 `telemetry?: Telemetry`。在实际调用入口建 `chat.stream`，捕获本次请求上下文。建流失败直接收尾。复用现有 `withLifecycle` 和错误转换点观察生成异常、错误帧、`data-public-service`、reader 失败。仅在首个可见文本块交付时 mark，忽略工具、推理、空白与后续文本。

- [x] **步骤 4　合并结束路径**　保持背压、取消和 `memory.settled` 的等待顺序。收尾完成只调用一次 finish。优先保留已知原因，拒绝派生的通用错误不覆盖拒绝，先发生的业务失败不因随后取消而改变。主动停止记 cancelled，不明断开记 interrupted，收尾失败单测，搜索降级只记 issue。

- [x] **步骤 5　验证通过**　重跑 `pnpm --filter agent exec vitest run src/observability/chat-operation.test.ts`。再执行 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/chat.integration.ts tests/integration/api/guest-chat.integration.ts`。逐帧对比原协议，首文本只记一次，断流不挂起，额度结算次数不变。

- [x] **步骤 6　检查并提交**　按全局约束核对本项差异后执行 `git commit -m "feat(chat): 记录流式聊天阶段和业务终态"`。

### Task 8：文档保存、工作流和重启恢复

**文件**

- 新增　`apps/agent/src/observability/document-operation.ts`、`apps/agent/src/observability/document-operation.test.ts`
- 修改　`apps/agent/src/services/document/documents.ts`、`apps/agent/src/services/document/workflow.ts`、`apps/agent/src/runtime/mastra.ts`、`apps/agent/src/api/server.ts`、`apps/agent/src/api/routes/workflows.ts`、`apps/agent/tests/integration/api/workflow.integration.ts`、`apps/agent/tests/integration/api/guest-documents.integration.ts`

**接口**

- 前置　Task 5、6。使用 requestContext(request)、Telemetry.beginOperation(operation, context)、OperationHandle.finish(result)。
- 产出　`createDocumentObserver(telemetry: Telemetry): DocumentObserver`，`start(runId: string, context: OperationContext): void`、`committed(runId: string, result: Result): void`、`release(runId: string): void`。注入 `createBackendStorage` 和 workflow 依赖。运行号仅供进程内查找。

- [x] **步骤 1　编写失败测试**　在本项列出的测试文件中加入以下用例和断言。

  - `savedThenCompleted → assert.equal(terminal.length,1)`
  - `rollbackOrSuspended → assert.equal(terminal.length,0)`
  - `staleGeneration → assert.equal(loserEvents.length,0)`
  - `recovery → assert.notEqual(recovered.operationId,prior.operationId)`

- [x] **步骤 2　确认失败**　运行 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/workflow.integration.ts tests/integration/api/guest-documents.integration.ts`，预期保存、暂停与恢复缺少可验证的提交后通知。

- [x] **步骤 3　绑定当前运行上下文**　创建返回 201 只计 HTTP 接收。沿用运行记录和代次保护，在实际生成上下文建立独立随机号。审核等待、重试、轮询均不报终态。仅在存活任务内保存映射，暂停释放引用，重启接管用新号和 `recovered=true`，不把 runId 发到云端。

- [x] **步骤 4　只在事务提交后通知**　检查 `runtime/mastra.ts` 中 saveDocument 调用的 `documentsFor(...).save` 和 workflow 中 `store.updateRun` 两条提交路径。在原锁和事务内判定自己是否写入终态，事务成功返回后仅由胜方通知。已有文档、旧代次、回滚、重复完成不通知。保持外部返回结构。

- [x] **步骤 5　验证并发与恢复**　并发覆盖保存胜出、失败、取消、恢复和进程退出。记录最后阶段，释放操作引用。提交到通知之间退出允许漏记，不通过扫描历史记录补发。

- [x] **步骤 6　验证通过**　重跑 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/workflow.integration.ts tests/integration/api/guest-documents.integration.ts`。另跑 `pnpm --filter agent exec vitest run src/observability/document-operation.test.ts` 通过，数据库中每次有效终态变更至多一条，恢复信号不包含业务编号。

- [x] **步骤 7　检查并提交**　按全局约束核对本项差异后执行 `git commit -m "feat(agent): 在文档终态提交后记录观测结果"`。

### Task 9：复述录音与评估独立计量

**文件**

- 修改　`apps/agent/src/api/routes/retelling-stream.ts`、`apps/agent/src/api/routes/retellings.ts`、`apps/agent/src/api/server.ts`、`apps/agent/src/services/retelling/reports.ts`、`apps/agent/src/services/retelling/assessment.ts`、`apps/agent/src/api/routes/retelling-stream.test.ts`、`apps/agent/tests/integration/api/retelling-stream.integration.ts`、`apps/agent/tests/integration/api/retelling-reports.integration.ts`、`apps/agent/tests/integration/api/guest-speech.integration.ts`

**接口**

- 前置　Task 5、6。使用 Telemetry.beginOperation(operation, context)、classifyPublicIssue(input)。
- 产出　`mountRetellingStream` 的 Dependencies 增加 `telemetry?: Telemetry`。`createSaveReport` 新增第三个可选参数 `telemetry?: Telemetry`，由 `mountRetellingReports` 传递。分别调用 `beginOperation("retelling.stream", context)` 与 `beginOperation("retelling.assess", context)`。

- [x] **步骤 1　编写失败测试**　在本项列出的测试文件中加入以下用例和断言。

  - `earlyClose → expect(outcomes).toEqual(["interrupted"])`
  - `sealThenClose → expect(outcomes).toEqual(["succeeded"])`
  - `cachedReport → assert.equal(assessStarts,0)`
  - `timeout → assert.equal(code,"SPEECH_TIMEOUT")`

- [x] **步骤 2　确认失败**　运行 `pnpm --filter agent exec vitest run src/api/routes/retelling-stream.test.ts`，预期现有流测试无法观察录音与封存终态。

- [x] **步骤 3　记录录音到封存**　每次有效 start 创建独立操作号，封存成功才计完成。覆盖启动拒绝、超时、供应商不可用、异常断连、主动停止、身份变化、服务关闭和重复 close。复用公共问题分类，不改变帧、连接查询串或鉴权。

- [x] **步骤 4　独立结算实际评估**　评估拿到实际工作租约后开始计量，依照评估与保存结果收尾。已有报告、抢租失败不算重复评估。使用音频、转写、分数、会话号哨兵检查出站。

- [x] **步骤 5　验证通过**　重跑 `pnpm --filter agent exec vitest run src/api/routes/retelling-stream.test.ts`。再执行 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/retelling-stream.integration.ts tests/integration/api/retelling-reports.integration.ts tests/integration/api/guest-speech.integration.ts`。封存成功与后续评估失败分开统计，消息与配额行为不变。

- [x] **步骤 6　检查并提交**　按全局约束核对本项差异后执行 `git commit -m "feat(agent): 分离复述流与评估阶段指标"`。

### Task 10：同一镜像交付各部署的公开配置

**文件**

- 修改　`compose.yaml`、`compose.production.yaml`、`docker/selfhost/web.Dockerfile`、`docker/selfhost/start-web.sh`、`docker/selfhost/Caddyfile`、`docker/selfhost/tests/compose.test.mjs`、`docker/selfhost/tests/entrypoint.test.mjs`、`docker/selfhost/tests/images.test.mjs`、`docker/selfhost/tests/proxy.test.mjs`、`docker/production/plan.mjs`、`docker/production/plan.test.mjs`、`docker/production/production.test.mjs`、`apps/web/vite.config.ts`

**接口**

- 前置　Task 1、4。使用 selectDevEnv(role, env) 的分端名单、Agent 启动命令和现有 Web 镜像。
- 产出　`GET /rum-config.json` 返回 `{enabled:false}` 或 `{enabled:true,deploymentMode,endpoint,release,sessionPercent,tracePercent}`。仅 Web 进程接收浏览器字段，Agent 接收 APM 字段。沿用现有发布计划的输入清单。

- [x] **步骤 1　编写失败测试**　在本项列出的测试文件中加入以下用例和断言。

  - `sameImage → assert.deepEqual(selfhostJSON,{enabled:false})`
  - `staleFile → assert.equal(afterFailure.includes(oldEndpoint),false)`
  - `cache → assert.match(cacheControl,/no-store/)`
  - `secret → assert.deepEqual(containersWithLicense,["agent"])`

- [x] **步骤 2　确认失败**　运行 `node --test docker/selfhost/tests/compose.test.mjs docker/selfhost/tests/proxy.test.mjs docker/production/plan.test.mjs docker/production/production.test.mjs`，预期容器没有独立配置或 Caddy 返回 SPA 页面。

- [x] **步骤 3　隔离 Compose 参数**　两个 Compose 按角色列举环境键，固定 selfhost 或 cloud，冲突关闭。校验 `docker/production/release.sh` 的受限环境，更新发布输入分类和快照。加仅改配置、仅改服务、仅改 Web 脚本的回归。检查迁移及构建无授权。

- [x] **步骤 4　原子发布配置**　Web 构建以当前 Web 源码、构建目标和依赖锁摘要生成 release，同时注入产物和公开配置。Alpine 安装 jq，入口保留 SITE_ADDRESS 校验，清除旧文件，用 `jq -n` 安全编码，在独立运行目录同卷原子替换。总关、非法值、编码失败只返回关闭或 404。若无法清旧文件，确保 Caddy 不再指向旧目录。不能让可选配置的失败触发 `set -e` 结束业务。

- [x] **步骤 5　验证精确匹配及缓存**　Caddy 配置精确 GET 路径和 no-store，优先于 SPA fallback，保留流转发、追踪头和请求号。用同一镜像连续模拟云端开启、自托管关闭、自托管自有端点，覆盖引号、换行、0 和非法百分比。

- [x] **步骤 6　验证通过**　重跑 `node --test docker/selfhost/tests/compose.test.mjs docker/selfhost/tests/proxy.test.mjs docker/production/plan.test.mjs docker/production/production.test.mjs`。另跑 `node --test docker/selfhost/tests/entrypoint.test.mjs docker/selfhost/tests/images.test.mjs`，隔离 Docker 测试项目全过，配置无其他端字段，发布判断仍能独立更新。

- [x] **步骤 7　检查并提交**　按全局约束核对本项差异后执行 `git commit -m "feat(deploy): 隔离各端遥测配置和发布输入"`。

### Task 11：客户端契约、配置验证与平台选择

**文件**

- 新增　`apps/web/src/lib/telemetry.ts`、`apps/web/src/app/telemetry/config.ts`、`apps/web/src/app/telemetry/config.test.ts`、`apps/web/src/app/telemetry/runtime.ts`、`apps/web/src/app/telemetry/runtime.test.ts`
- 修改　`apps/web/vite.config.ts`、`apps/web/ARCHITECTURE.md`

**接口**

- 前置　Task 10。使用 Task 10 的公开 JSON 契约、IS_DESKTOP 和 resolveServiceOrigin。
- 产出　`ClientTelemetry.reportError(summary: ErrorSummary): void`、`noopClient: ClientTelemetry`。`parseConfig(raw: unknown): PublicConfig | null`。`createRuntime(deps: RuntimeDeps): ClientRuntime` 暴露 `start(): Promise<void>`、`setAllowed(value: boolean): void`、`bindScope(signal: AbortSignal): () => void`、`dispose(): void` 和稳定的 client。注入配置读取器和 `load(config: PublicConfig, signal: AbortSignal): Promise<ClientAdapter>`。适配器实现报告与同步禁发 `stop(): void`。

- [x] **步骤 1　编写失败测试**　在本项列出的测试文件中加入以下用例和断言。

  - `desktopNoBridge → expect(fetch).not.toHaveBeenCalled()`
  - `htmlOrStringFalse → expect(load).not.toHaveBeenCalled()`
  - `twice → expect(configReads).toBe(1)`
  - `concurrentStart → expect([configReads, sdkLoads, activeAdapters]).toEqual([1, 1, 1])`
  - `disposeBeforeReady → expect([sent.length, activeAdapters]).toEqual([0, 0])`
  - `zeroSession → expect(startSdk).not.toHaveBeenCalled()`
  - `beforeReady → expect(replayed).toHaveLength(0)`

- [x] **步骤 2　确认失败**　运行 `pnpm --filter web exec vitest run src/app/telemetry/config.test.ts src/app/telemetry/runtime.test.ts`，预期缺少不依赖厂商 SDK 的客户端生命周期。

- [x] **步骤 3　定义空实现与生命周期**　lib 仅放类型和空实现。摘要限制为枚举 code、stage、最多 5 个可信构建帧与可选 UUID。app 持有实例，按 `IS_DESKTOP` 选唯一读取器和懒加载器，测试两种构建变量。配置和授权就绪前使用空实现。按页面或窗口合并并发 start，配置读取和加载各复用进行中的 Promise。重复设置相同授权不重启，dispose 幂等且不可重新启动。初始化异常在边界处理，先封出站再清理。

- [x] **步骤 4　安全读取配置**　浏览器只读一次同源配置，`credentials: omit`、`redirect: error`、`cache: no-store`，建议 1500ms 超时。拒绝非 JSON、404、重定向、HTML、非布尔、超范围和错误目标。校验 HTTPS、允许的阿里云主机边界、精确路径、唯一 workspace 与 service_id，拒绝用户名、额外参数和片段。部署方负责核对目标资源归属。

- [x] **步骤 5　隔离两种目标**　Vite 仅浏览器开发服务提供 dev 配置，保持 envDir、envPrefix 隔离。桌面只读受限桥，缺失或拒绝即停。按规格 7.3 固定字段，采样缺省 100/10，零追踪不注入。同步架构文档记录所有者与依赖方向。 浏览器与桌面在无公开配置时也要能读自己的构建号。用构建时生成的固定标识统一客户端和公开配置的 release，禁止读取服务端版本。

- [x] **步骤 6　验证通过**　重跑 `pnpm --filter web exec vitest run src/app/telemetry/config.test.ts src/app/telemetry/runtime.test.ts`。测试全部通过，配置延迟不阻塞 UI，空实现不写缓存、不监听、不改 fetch，开发配置不暴露服务端变量。

- [x] **步骤 7　检查并提交**　按全局约束核对本项差异后执行 `git commit -m "feat(web): 建立客户端观测边界和单平台装配"`。

### Task 12：用户授权、工作区切换与撤销

**文件**

- 新增　`apps/web/src/app/telemetry/provider.tsx`、`apps/web/src/app/telemetry/provider.test.tsx`、`apps/web/src/app/telemetry/consent.tsx`
- 修改　`apps/web/src/app/app.tsx`、`apps/web/src/app/app-sidebar.tsx`、`apps/web/src/app/app-sidebar.test.tsx`、`apps/web/src/app/workspace/workspace-gate.tsx`、`apps/web/src/app/telemetry/runtime.ts`、`apps/web/src/main.tsx`、`apps/web/src/app/telemetry/runtime.test.ts`

**接口**

- 前置　Task 11。使用 createRuntime(deps)、ClientRuntime.setAllowed(value)、bindScope(signal)、dispose()。
- 产出　`TelemetryProvider({runtime, children}: Props)` 订阅入口持有的 runtime，`useConsent(): {available: boolean, allowed: boolean, setAllowed(value: boolean): void}`。通过 `runtime.bindScope(mounted.scope.signal)` 绑定工作区。给功能层传 `ClientTelemetry`，禁止功能反向依赖 app。

- [x] **步骤 1　编写失败测试**　在本项列出的测试文件中加入以下用例和断言。

  - `unresolvedConsent → expect(sdkImports).toBe(0)`
  - `revokeDuringLoad → expect(sent).toHaveLength(0)`
  - `guestToMember → expect(oldSignal.aborted).toBe(true)`
  - `storageDenied → expect(allowed).toBe(false)`
  - `strictReplay → expect([reads, starts, activeListeners]).toEqual([1, 1, 1])`
  - `sameScopeRebind → expect([oldReleaseAffectedNew, sessionRestarts]).toEqual([false, 0])`
  - `abortBeforeCleanup → expect(sentFromExpiredScope).toHaveLength(0)`
  - `rootDisposed → expect([activeListeners, activeAdapters]).toEqual([0, 0])`

- [x] **步骤 2　确认失败**　运行 `pnpm --filter web exec vitest run src/app/telemetry/provider.test.tsx src/app/app-sidebar.test.tsx`，预期缺少可操作的授权入口和撤销保护。

- [x] **步骤 3　提供授权入口**　建议在浏览器侧栏为游客和成员提供默认关闭的“发送诊断数据”选项，简述用途、第三方接收、IP 与设备信息、撤销范围。仅在部署允许时展示，按当前站点保存明确选择，不绑定账号。拒绝、读取失败、跨标签关闭时禁止发送。桌面由原生菜单管理。在 main 的 React 树外创建 runtime，保持 `<StrictMode><App … /></StrictMode>`，通过 App 注入，render 后异步 start。首次使用关闭的加载器，Task 13、15 分别替换。Provider 每次 Effect 只释放本次订阅，真实入口卸载与 HMR 由入口 dispose。

- [x] **步骤 4　同步撤销与释放**　给 bindScope 的每次绑定独立令牌，返回的清理只解除对应绑定。对同一 signal 重绑保留会话，覆盖身份复核遮罩恢复。旧回调发送前同步检查 signal.aborted、当前 Scope 和授权代次。撤销与 Scope 失效立即生效，不能等到下一轮 Effect。先阻断发送和异步结果，再清队列、监听、会话和旧编号，迟到的实例立即 stop。不能可靠轮换会话时禁止跨身份关联，无法安全隔离时保持关闭。覆盖登录、退出、访客转成员、取消后重新授权、旧回调晚到。

- [x] **步骤 5　验证通过**　重跑 `pnpm --filter web exec vitest run src/app/telemetry/provider.test.tsx src/app/app-sidebar.test.tsx`。再执行 `pnpm --filter web exec vitest run src/app/telemetry/runtime.test.ts src/app/app-storage-failure.test.tsx src/app/workspace/workspace-preload.test.tsx src/features/settings/use-ai-services.test.tsx`，拒绝和失效上下文均无补发，业务继续可用。

- [x] **步骤 6　检查并提交**　按全局约束核对本项差异后执行 `git commit -m "feat(web): 用户控制诊断采集并隔离工作区"`。

### Task 13：浏览器原生 RUM、路由与 React 错误

**文件**

- 新增　`apps/web/src/app/telemetry/browser.ts`、`apps/web/src/app/telemetry/browser.test.ts`、`apps/web/src/app/telemetry/errors.ts`、`apps/web/src/app/telemetry/errors.test.ts`、`apps/web/src/lib/rum-policy.ts`、`apps/web/src/lib/rum-policy.test.ts`
- 修改　`apps/web/package.json`、`pnpm-lock.yaml`、`apps/web/src/main.tsx`、`apps/web/src/app/router.tsx`、`apps/web/ARCHITECTURE.md`、`apps/web/src/app/app.tsx`

**接口**

- 前置　Task 11、12。使用 ClientRuntime、ClientAdapter、useConsent()、MASTRA_URL 和现有 hash 路由。
- 产出　`loadBrowser(config: PublicConfig, signal: AbortSignal): Promise<ClientAdapter>`。纯函数 `allowRequest(url: string, origin: string): boolean`、`projectEvent(raw: unknown): SafeEvent | null`。应用边界 `capture(error: unknown, stage: ClientStage): void` 在本地清洗后调用 `reportError(summary)`。

- [x] **步骤 1　编写失败测试**　在本项列出的测试文件中加入以下用例和断言。

  - `sameOriginAuth → expect(headers.has("traceparent")).toBe(false)`
  - `spoofHost → expect(allowRequest(evil,origin)).toBe(false)`
  - `reactAndGlobal → expect(events).toHaveLength(1)`
  - `replayThenNewFailure → expect([views, firstFailureReports, retryReports]).toEqual([1, 1, 1])`
  - `nested → expect(JSON.stringify(wire)).not.toContain("PRIVATE_TEST_SENTINEL")`
  - `sample → expect(options.sessionConfig.sampling).toBe(100)`

- [x] **步骤 2　确认失败**　运行 `pnpm --filter web exec vitest run src/lib/rum-policy.test.ts src/app/telemetry/browser.test.ts src/app/telemetry/errors.test.ts`，预期SDK 配置、事件投影和重复捕获还没有契约。

- [x] **步骤 3　按需启动浏览器 SDK**　只在 Web 安装指定浏览器 SDK。沿用 Task 12 的唯一启动入口，保留根 StrictMode，桌面目标临时保持空实现。按 hash 路由取匹配模板，找不到记 unknown。保留经验证可清洗的页面性能、Web Vitals、允许 API、脚本异常和未处理拒绝，关闭全量点击、资源明细、console、远程放宽、离线重放和回放。

- [x] **步骤 4　限定追踪目标**　从实际业务路由列出正向清单，解析相对 URL 后比较协议、主机、端口和路径段，拒绝相似域名、编码绕过、认证、密钥、外部重定向及上报地址。独立限制 API 记录和 `tracing.allowedUrls`。SDK 独占 traceparent 注入，禁 baggage、tracestate。会话、追踪均用百分数，覆盖 0/10/100。

- [x] **步骤 5　清洗与去重**　在采集入口和 beforeReport 重建事件及公共字段，验证丢弃返回值的真实行为。用假传输检查 referrer、hash、头、正文、路径、cause、DOM、资源、嵌套扩展。禁止在 render、ref 回调或展示错误的 Effect 中直接上报。对同一故障的 React 根、路由和全局回调按异常对象与本次操作去重，重放不重复计 PV，显式重试的同码新异常仍计入。保留原有错误 UI，不可恢复资源失败只报固定码。无法安全控制的采集器关闭。

- [x] **步骤 6　验证通过**　重跑 `pnpm --filter web exec vitest run src/lib/rum-policy.test.ts src/app/telemetry/browser.test.ts src/app/telemetry/errors.test.ts`。另跑 `pnpm --filter web build` 通过，未同意不请求 SDK 代码块，单次异常只报一次，关闭跟踪保留安全症状。

- [x] **步骤 7　检查并提交**　按全局约束核对本项差异后执行 `git commit -m "feat(web): 接入受控的浏览器 RUM 与错误边界"`。

### Task 14：桌面打包配置、主进程授权和受限桥

**文件**

- 新增　`apps/desktop/scripts/rum-config.mjs`、`apps/desktop/scripts/rum-config.test.mjs`、`apps/desktop/electron/telemetry.ts`、`apps/desktop/electron/telemetry.test.ts`
- 修改　`apps/desktop/package.json`、`pnpm-lock.yaml`、`apps/desktop/scripts/package.mjs`、`apps/desktop/scripts/build-main.mjs`、`apps/desktop/scripts/package-resources.mjs`、`apps/desktop/electron-builder.yml`、`apps/desktop/electron/main.ts`、`apps/desktop/electron/preload.ts`、`apps/desktop/electron/service.ts`

**接口**

- 前置　Task 1、11、13。使用 partitionFor(origin)、resolvePackageOrigin、Task 11 的配置校验规则与 Task 13 的白名单测试向量。
- 产出　`readDesktopConfig(env, origin, release)` 返回关闭或绑定 origin 的桌面公开配置。`startDesktopTelemetry(deps: DesktopDeps): DesktopController` 提供 `disable(): void` 与 `dispose(): void`。preload 仅暴露 `window.diagnostics.read(): Promise<DesktopPublicConfig>` 和 `onDisabled(cb: () => void): () => void`。关闭只返回 `{enabled:false}`。

- [x] **步骤 1　编写失败测试**　在本项列出的测试文件中加入以下用例和断言。

  - `beforeReady → expect(order).toEqual(["lock","init","ready"])`
  - `mismatch → expect(requireSdk).not.toHaveBeenCalled()`
  - `untrustedFrame → expect(reply).toEqual({enabled:false})`
  - `revoked → expect(forwardedAfterDisable).toBe(0)`
  - `partition → expect(sdkPartition).toBe(partitionFor(origin))`

- [x] **步骤 2　确认失败**　运行 `pnpm --filter desktop exec vitest run electron/telemetry.test.ts electron/service.test.ts scripts/rum-config.test.mjs`，预期缺少按发布目标校验的启动策略和安全桥。

- [x] **步骤 3　固定依赖和打包目标**　在 desktop 的 dependencies 固定 Electron SDK。开发入口绑定 dev，打包显式指定模式和后端，按 `package-origin.mjs` 规范化。打包时将本次公开配置和版本与实际后端绑定，运行时重新比对。默认关闭，禁用时产物不留地址。esbuild CJS external 保留 SDK 包，builder 收入相对 preload 资源，剔除多余 map。

- [x] **步骤 4　读取本机授权**　建议由 `buildMenu` 提供“发送诊断数据”和说明，主进程在 userData 按部署与后端隔离保存选择，写入失败提示并保持关闭。单实例锁后同步读，首次同意下次启动生效。允许时才在 ready 前加载 SDK，`autoInject:false`，窗口和探针复用同一 partition。初始化失败或超时不耽误开窗。

- [x] **步骤 5　校验窗口与来源**　只给登记窗口的当前主框架返回就绪配置，精确比较 app 协议、mastra-shell 主机和入口文件，开发仅额外允许指定回环来源。拒绝扩展、iframe、导航后的旧 frame、弹窗。保留 sandbox 和 contextIsolation。测试 SDK 自有 IPC 的来源和禁发边界，不能保证则禁用该通道。

- [x] **步骤 6　停止发送并释放**　先在主进程截断发送，再通知全部窗口释放。主进程仅启动、受控请求和安全异常，标明 main、renderer 或 unknown。禁 crash、离线、RPC、profiling、console 和未经清洗的自动事件。主进程独立实现出站投影，覆盖队列、SDK 故障、退出和窗口恢复。

- [x] **步骤 7　验证通过**　重跑 `pnpm --filter desktop exec vitest run electron/telemetry.test.ts electron/service.test.ts scripts/rum-config.test.mjs`。另跑 `VITE_BACKEND_BASE_URL=http://127.0.0.1:4111 pnpm --filter desktop build:main` 通过。未授权无加载，包内无 LicenseKey，主进程正常开关窗与退出。

- [x] **步骤 8　检查并提交**　按全局约束核对本项差异后执行 `git commit -m "feat(desktop): 约束桌面探针启动与本地授权"`。

### Task 15：桌面渲染端与 Web 构建互斥

**文件**

- 新增　`apps/web/src/app/telemetry/electron.ts`、`apps/web/src/app/telemetry/electron.test.ts`、`apps/web/src/diagnostics.d.ts`
- 修改　`apps/web/src/main.tsx`、`apps/web/vite.config.ts`、`apps/web/ARCHITECTURE.md`、`apps/desktop/scripts/package-resources.mjs`

**接口**

- 前置　Task 11–14。使用 createRuntime(deps)、ClientAdapter、window.diagnostics.read()、onDisabled(cb)。
- 产出　`loadElectron(config: Extract<DesktopPublicConfig, {enabled: true}>, signal: AbortSignal): Promise<ClientAdapter>` 与 `readDesktop(): Promise<DesktopPublicConfig>` 对接 Task 14 的只读桥。在 `createRuntime` 装配本目标读取器与加载器，复用 `allowRequest`、`projectEvent`。

- [x] **步骤 1　编写失败测试**　在本项列出的测试文件中加入以下用例和断言。

  - `bridgeMissing → expect([webFetch,webImport]).toEqual([0,0])`
  - `sample → expect(options.sessionConfig.sampleRate).toBe(1)`
  - `trace → expect(options.tracing.sample).toBe(10)`
  - `lateImport → expect(started).toBe(0)`
  - `ipcOnly → expect(directPosts).toBe(0)`
  - `replayOneWindow → expect([bridgeReads, activeDisableListeners, sdkInits]).toEqual([1, 1, 1])`
  - `disabledBeforeReadResolves → expect(rendererPosts).toHaveLength(0)`

- [x] **步骤 2　确认失败**　运行 `pnpm --filter web exec vitest run src/app/telemetry/electron.test.ts src/app/telemetry/runtime.test.ts`，预期尚无渲染端授权读取和独立 SDK 加载分支。

- [x] **步骤 3　隔离目标依赖**　以 `IS_DESKTOP` 静态裁剪动态 import。Vite 仅桌面目标从 desktop 的依赖解析 `@arms/rum-electron/browser` 公开子路径，使用目标专用虚拟模块与最小类型声明。浏览器构建不访问 desktop 目录，不复制 Electron 主包。测试开发与生产构建的模块图。

- [x] **步骤 4　手动初始化渲染端**　每个窗口由入口 runtime 先订阅禁用再读取授权，校验后端、模式、窗口和代次。订阅独立于 React 重放，桥接响应晚于禁用时直接丢弃，真实释放后监听归零。手动初始化 hash 模式，明确 endpoint、受控错误、API、追踪白名单，100% 会话换算 1，追踪仍为 10。经 SDK IPC 发往主进程。零采样、拒绝、桥失败无浏览器回退。

- [x] **步骤 5　验证失效路径**　验证导航、多个窗口、撤销发生在加载中、Scope 失效和热更新。重复事件只发一次，统一清理监听和引用。不放开 preload 权限，不新增任意消息通道。

- [x] **步骤 6　验证通过**　重跑 `pnpm --filter web exec vitest run src/app/telemetry/electron.test.ts src/app/telemetry/runtime.test.ts`。测试全部通过。依次执行 `pnpm --filter web build` 和 `VITE_BACKEND_BASE_URL=http://127.0.0.1:4111 pnpm --filter web build:desktop`，每次先保存模块清单再运行下一次。两个目标只含各自 SDK。

- [x] **步骤 7　检查并提交**　按全局约束核对本项差异后执行 `git commit -m "feat(desktop): 按构建目标接入独立的渲染端 RUM"`。

### Task 16：失败提示与单次请求排障编号

**文件**

- 新增　`apps/web/src/lib/http/request-diagnostics.test.ts`
- 修改　`apps/web/src/lib/http/request.ts`、`apps/web/src/lib/http/workspace-fetch.ts`、`apps/web/src/lib/telemetry.ts`、`apps/web/src/app/telemetry/provider.tsx`、`apps/web/src/features/chat/runtime/chat-transport.ts`、`apps/web/src/features/chat/runtime/chat-transport.test.ts`、`apps/web/src/features/chat/runtime/conversation-runtime-slot.tsx`、`apps/web/src/features/chat/runtime/conversation-runtime-slot.test.tsx`、`apps/web/src/features/chat/runtime/chat-runtime-integration.test.tsx`、`apps/web/src/features/chat/components/assistant.tsx`、`apps/web/src/features/chat/components/assistant.test.tsx`

**接口**

- 前置　Task 5、7、12、13、15。使用服务端 X-Request-Id、workspaceFetch(scope, fetchImpl)、ClientTelemetry.reportError(summary)。
- 产出　`readRequestId(response: Response): string | undefined`。`ConversationApiError` 末尾新增可选 `requestId?: string`。`ChatTransportOptions.beginAttempt?: () => (id: string | undefined) => void` 在实际发送前取得本次尝试专用的响应回调，令牌仅在本地使用。`useClientTelemetry(): ClientTelemetry` 只读取 lib 中以 noop 为默认值的上下文，app 提供实现。

- [x] **步骤 1　编写失败测试**　在本项列出的测试文件中加入以下用例和断言。

  - `badHeader → expect(readRequestId(response)).toBeUndefined()`
  - `stream200 → expect(copied).toContain(startId)`
  - `parallelRetry → expect(copied).not.toContain(otherId)`
  - `draftRebind → expect([chatPosts, copiedId, reports.length]).toEqual([1, firstId, 1])`
  - `lateAfterRetry → expect([copiedId, staleReports]).toEqual([retryId, 0])`
  - `scopeChange → expect(reports).toHaveLength(0)`
  - `noResponse → expect(copied).toEqual([utc,release])`

- [x] **步骤 2　确认失败**　运行 `pnpm --filter web exec vitest run src/lib/http/request-diagnostics.test.ts src/features/chat/runtime/chat-transport.test.ts src/features/chat/runtime/conversation-runtime-slot.test.tsx src/features/chat/components/assistant.test.tsx`，预期错误对象和建流后的失败提示无法获取对应请求号。

- [x] **步骤 3　绑定请求尝试**　普通请求与流在收到响应时读取校验过的 UUID。保持 workspaceFetch 的来源、取消和身份规则，禁止手拼 traceparent。在 transport 的 fetch 内建立尝试，按 Scope、runtimeKey 和尝试代次关联响应、错误与流结束。继续调用 `attachRuntime(runtimeKey, runtime)` 返回的 release，不改注册表。重绑、草稿转正式会话或切换视图不重置在途编号。显式重试先清空旧编号，拒绝旧代次写回。无法确定错误归属时省略编号。

- [x] **步骤 4　提供复制入口**　错误提示提供用户主动复制的白名单摘要，只有 UTC 时间、当前客户端构建号、有效排障号或可用事件号。无编号、剪贴板拒绝保留原提示。客户端版本来自本次构建，用户关闭 RUM 仍可查看服务器返回的编号。

- [x] **步骤 5　报告安全症状**　在已捕获的聊天失败入口调用 `reportError(summary)`，200 后错误沿用建流编号。409、身份取消和主动停止不报异常，不在 HTTP 工具或共享 UI 导入 SDK。测试复制结果无提示原文、账号、正文、堆栈或 URL。

- [x] **步骤 6　验证通过**　重跑 `pnpm --filter web exec vitest run src/lib/http/request-diagnostics.test.ts src/features/chat/runtime/chat-transport.test.ts src/features/chat/runtime/conversation-runtime-slot.test.tsx src/features/chat/components/assistant.test.tsx`。另跑 `pnpm --filter web exec vitest run src/lib/http/workspace-fetch.test.ts src/features/chat/conversations/chat-runtime-registry.test.ts src/features/chat/runtime/chat-runtime-integration.test.tsx`，全部通过。并发对话、重试、登出、无响应、旧服务和禁用 RUM 均能显示正确提示，失败只出现一条客户端症状。

- [x] **步骤 7　检查并提交**　按全局约束核对本项差异后执行 `git commit -m "feat(web): 为失败请求提供可复制的排障信息"`。

### Task 17：跨端离线验收与私有 Source Map

**文件**

- 新增　`scripts/telemetry-smoke.mjs`、`scripts/telemetry-smoke.test.mjs`、`scripts/private-maps.mjs`、`apps/web/scripts/telemetry.browser.mjs`、`apps/agent/tests/smoke/telemetry.smoke.mjs`、`apps/desktop/scripts/telemetry.smoke.mjs`
- 修改　`apps/web/vite.config.ts`、`apps/desktop/scripts/build-main.mjs`、`apps/desktop/scripts/package-resources.mjs`、`apps/desktop/electron-builder.yml`、`apps/agent/scripts/build-backend.mjs`、`docker/selfhost/web.Dockerfile`、`docker/selfhost/agent.Dockerfile`、`.gitignore`、`docker/production/plan.mjs`、`docker/production/plan.test.mjs`

**接口**

- 前置　Task 1–16。使用 Task 1–16 的实际入口、内存替身和构建命令，不改变产品开关。
- 产出　`runScenario(target, switches): Promise<Evidence>` 只返回模块名、出口计数、脱敏 Span 与结果。`archiveMaps(target, release, files): Promise<Manifest>` 将应用、实际版本、产物摘要关联到私有目录。`node scripts/telemetry-smoke.mjs` 统一执行，失败返回非零。

- [x] **步骤 1　编写失败测试**　在本项列出的测试文件中加入以下用例和断言。

  - `disabled → assert.deepEqual([sdkLoads,posts,traceHeaders],[0,0,0])`
  - `strictDev → assert.deepEqual([webConfigReads, desktopBridgeReads, desktopWebConfigReads],[1,1,0])`
  - `oneIntent → assert.deepEqual([chatPosts, symptomCount, serverTerminals],[1,1,1])`
  - `trace → assert.equal(server.parentSpanId,client.spanId)`
  - `untrustedFrame → assert.equal(ipcEvents,0)`
  - `sentinel → assert.equal(leaks.length,0)`
  - `privateMaps → assert.deepEqual(distributedMaps,[])`

- [x] **步骤 2　确认失败**　运行 `node --test scripts/telemetry-smoke.test.mjs`，预期当前缺少跨端证据，桌面 dist 的 map 会被通配复制。

- [x] **步骤 3　建立隔离验收器**　先写有意混入错误 SDK、敏感哨兵、失配父子 Span 和公开 map 的负例，验证验收器能报错。用现有 Playwright、临时 Electron 用户目录、测试库与本地 Hono，测试传输替身拦截 SDK 最终序列化内容，网络默认拒绝外网。替换整个 SDK 的用例只证明装配逻辑，单列结果。 复用现有本地依赖，离线测试前具备 Docker、可用图形会话、Playwright 浏览器和 Electron 运行时。

- [x] **步骤 4　核对各目标和父子链路**　先在 Chromium 和 Electron 开发入口执行 StrictMode 重放场景，检查一次授权、一次失败、显式重试、撤销与真实关闭。复用 `apps/web/scripts/observe-requests.mjs` 的 count 比较每次动作前后的请求增量，verify 仅用于预期 2xx 的路径，失败和中止另验状态，结束调用 dispose。检查聊天、文档访问和评估无额外写入，遥测按事件计数，批量传输请求数单独记录。再串行构建并分别保存浏览器、桌面渲染、主进程和 Agent 产物，验证实际入口及打包目录中的 SDK preload。覆盖 dev、selfhost、cloud，规格 7.2 五种组合，关闭后零出站，迟到授权、恶意 frame、扩展、跨身份和所有端初始化失败。仅在隔离目标固定追踪 100% 验证父子关系、重试新 Span、响应编号与 HTTP 200 后的失败。

- [x] **步骤 5　注入故障**　对比空实现、内存替身与原生适配器。注入 404、429、超时、断网和排队上限，比较就绪、鉴权、额度、聊天字节流、退出时间，确认无递归和落盘。记录采样丢失、平台不可验证和不支持的采集器，不将跳过项计为通过。

- [x] **步骤 6　隔离私有映射**　构建阶段生成隐藏或 external map，复制前移出 out、dist 和 resources。各 Dockerfile 显式 COPY 私有映射脚本并用独立私有导出阶段，运行镜像不包含应用 map。私有索引不入库，按应用、版本与摘要离线匹配一条已知帧，错版只给固定原因。测试 Caddy 不返回源码，安装目录与客户端包不含私有文件或授权。将脚本纳入 Web 和 Agent 受影响构建输入，补计划回归。

- [x] **步骤 7　验证通过**　重跑 `node --test scripts/telemetry-smoke.test.mjs`。再运行 `node --test docker/production/plan.test.mjs` 和 `node scripts/telemetry-smoke.mjs`。记录逐场景结果、关闭证据、唯一上报链路、打包资源与映射检查。无图形环境或无法隔离的项目列为未验收，阻止对应目标默认开启。

- [x] **步骤 8　检查并提交**　按全局约束核对本项差异后执行 `git commit -m "test(telemetry): 验证跨端隔离和私有构建产物"`。

**验收边界**　实际跨端验收使用 Chromium、临时目录中的 Electron 和 Node SDK 内存处理器。部署组合分层测试。未覆盖签名安装包、全栈持续过载、所有端同时故障和云端实际接收，不计为通过，保持默认关闭。

### Task 18：上线门槛、告警样例与独立回退

**文件**

- 新增　`docs/operations/production-observability.md`、`scripts/telemetry-runbook.test.mjs`
- 修改　`README.md`

**接口**

- 前置　Task 17。使用 Task 17 的 Evidence 和规格 5.3、7.4、8、9 的指标与验收表。
- 产出　手册按部署提供启停表、六类告警、五条排障路径、费用台账和回退清单。`evaluateWindow(samples, policy): AlertState` 仅为测试夹具，输入聚合样本，输出正常、触发、恢复或缺数，不引入线上告警进程。 `fires(failed, succeeded)` 仅判断当前窗口是否达标，另测连续轮次与去重。

- [x] **步骤 1　编写失败测试**　在本项列出的测试文件中加入以下用例和断言。

  - `underMinimum → assert.equal(fires(2,18),false)`
  - `threshold → assert.equal(fires(3,27),true)`
  - `missing → assert.notEqual(state,"recovered")`
  - `rejectOnly → assert.equal(denominator,0)`
  - `disabled → assert.equal(gapAlert,false)`

- [x] **步骤 2　确认失败**　运行 `node --test scripts/telemetry-runbook.test.mjs`，预期手册、阈值示例和回退说明缺失。

- [x] **步骤 3　定义指标和窗口**　在手册列出环境键、归属、版本、域名许可、开关生效时间、故障隔离、实际可采信号及缺口。用测试校验手册阈值表与边界夹具一致。业务失败率只以成功加失败为分母，P95 合并直方图计算。每分钟评估、连续 2 轮触发、同组 15 分钟合并、足量连续 3 轮正常恢复。

- [x] **步骤 4　编写告警样例**　按规格第 8 节口径编写告警样例。外部每 30 秒检查公开入口，连续 3 次不可达独立触发，禁止公开 readyz。核心 5 分钟样本 ≥30 且失败率 ≥10%。聊天 10 分钟有效首文本 ≥30 且 P95 >8 秒，或成功加失败加中断 ≥30 且中断占比 ≥10%。JS 同版本同组 10 分钟 ≥3 会话。全站额度首次通知当天合并，繁忙 5 分钟 ≥5 次。启用且有流量时缺数 5 分钟或持续丢弃告警。

- [x] **步骤 5　编写值班路径**　演练文档涵盖 Web 白屏和 Electron 应用详情、500 的 CLIENT 与 SERVER、200 后断流、201 后工作流及复述失败、处置后核验。明确查询 Trace ID 与请求号的限制、AppNotReady、上报失败与业务恢复的区别。记录脱敏时间、版本、阶段和影响，缺数不自动恢复，不重放写入。

- [x] **步骤 6　列出发布与预算检查**　列出发布方另行执行的事项。按环境隔离应用，同部署同地域同工作空间，生产换独立授权，建议应用名为 `feynman-web-<env>`、`feynman-electron-<env>`、`feynman-node-<env>`，配置只读、保留、通知和预算。每天分别统计 RUM、APM 抵扣前用量与实付，70% 提醒、90% 先降详细追踪再降会话。启用顺序为服务端、小范围浏览器、桌面。各阶段检查上一阶段证据，无安全证明保持关闭。

- [x] **步骤 7　记录回退路径**　写清回退。敏感风险先停源和接收，处置已上传数据。Web、Agent 调整开关后重建对应容器，浏览器重新加载。Agent 可退回 `node dist/backend.mjs`。桌面本机撤销、重启或重新发布，必要时停云端接收。同步关闭缺数告警。根采样 0 仍可能继承父决定，完整停追踪需关客户端注入和服务端 Trace 导出。

- [x] **步骤 8　验证通过**　重跑 `node --test scripts/telemetry-runbook.test.mjs`。依次运行 `pnpm typecheck`、`pnpm test`、`pnpm --filter agent test:backend`、`pnpm --filter agent test:mastra-pg`、`pnpm --filter agent smoke:built`、`pnpm --filter web lint`、`pnpm build` 和 Task 17 的离线验收。对照规格第 9 节逐行保存结果，分开记录基线失败与新增失败。未执行的控制台操作明确标为待部署方完成。

- [x] **步骤 9　检查并提交**　按全局约束核对本项差异后执行 `git commit -m "docs(ops): 交付线上观测告警排障和回退手册"`。
