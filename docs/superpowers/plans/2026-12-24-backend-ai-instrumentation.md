# 后端 Mastra 与 Vercel AI 自动插桩实现计划

> **面向代理式工作者：** 使用 superpowers:executing-plans，在当前工作区内联执行。逐项勾选，完整执行计划时每个任务单独提交。

**目标：** 两条 AI 调用路径都能关联服务端请求，模型用量可核对，正文不进入云端，现有本地观测和业务行为保持稳定。

**架构：** 由 APM 适配器在加载业务模块前注册官方 ESM 钩子，在同一个 NodeSDK 中启用两个插件。复用 Mastra Observability 和 SDK 的指标能力。用独立进程和回环接收端检验实际行为。

**技术栈：** TypeScript、Node.js 24、tsx、esbuild、@loongsuite/cms_node_sdk 1.0.13、Mastra、ai 7、Vitest、node:test、PostgreSQL。

**规格：** [后端 Mastra 与 Vercel AI 自动插桩设计](../specs/2026-12-24-backend-ai-instrumentation-design.md)

## 全局约束

- 文件路径默认相对 `apps/agent/`，命令从仓库根目录运行。先读规格，按任务顺序实施。使用现有依赖和启动入口，不创建工作树、不拆分子代理。每个任务只暂存本任务文件，执行 `git diff --cached --check` 后提交。
- 复用 `readApmConfig → bootService → createArmsTelemetry`。保留现有环境变量、parent-based 采样、两秒关闭上限、默认 HTTP 慢阈值、日志关联、Runtime、业务埋点和本地导出器。无效配置及 APM 关闭时不加载钩子。禁止在业务层导入 SDK、在全局启动选项预加载探针或增加另一条导出链路。
- 行为变更按先红后绿执行。用临时合成凭据与独立回环服务，子进程显式传入白名单配置，不读取本机开发密钥。不得向真实模型厂商或云端发送自动化测试数据。每次切换插件、loader 或采样设置都使用新进程。测试文件的顶层不能提前导入 AI 业务模块。
- 在部署基线 Node 24 和当前开发 Node 上分别记录 `node -v` 与结果。执行使用构建产物的命令前先运行 `pnpm --filter agent build`。可复用构建脚本已有的独立 `apm.mjs`、`bootstrap.mjs`、`backend.mjs` 和外部依赖策略。
- 执行前运行 `pnpm --filter agent test`、`pnpm --filter agent typecheck`、`pnpm --filter agent build`、`node apps/agent/tests/smoke/apm-native.mjs all`，记录基线。任务 2 打开插件后先在回环环境完成任务 3 至 5，计数、凭据或业务行为存在回归时不得发布。每项声明需有实测结果。数据库或云端不可用时分别标注尚未覆盖的证据。

## 审查重点

1. 插件配置为 true 仍可能未命中 ESM 模块。用真实模型调用核对源码及产物，禁止手工生成预期 Span。
2. 同一组 Token 可出现在 Agent、步骤和模型上。两种插件的重叠必须通过单次推理、真实多轮、指标增量分别核对。
3. SDK 的正文开关未必覆盖错误、工具描述和可配置元数据。核对最终载荷，不能只检查内存属性。
4. 钩子影响整个进程。关注导入顺序、热重启、流式取消、异步隔离、Studio 双写和非 AI 回归。

## 文件与依赖

| 所有者 | 创建或修改的文件 | 责任 |
| --- | --- | --- |
| 后端 APM | 修改 `src/observability/arms.ts`、`arms.test.ts`。新增 `src/observability/ai-hooks.ts`、`ai-hooks.test.ts` | 官方 loader 一次性注册、降级、插件与正文策略 |
| 启动边界 | 复用 `src/observability/bootstrap.ts`、`dev/backend.ts`、`src/bootstrap.ts`、`scripts/build-backend.mjs` | 维持先 APM 后业务的动态加载顺序 |
| 回环验收 | 修改 `tests/smoke/apm-fixture.mjs`、`apm-native.mjs`。新增 `tests/smoke/apm-ai.mjs`、`apm-ai-worker.mjs` | 父进程模拟模型与接收端，子进程执行业务与探针。接入现有 all 场景 |
| 数据库验收 | 新增 `tests/integration/observability/ai-apm.integration.ts`，复用 `tests/helpers/isolated-storage.ts`、`tests/helpers/observability.ts` | 独立测试库和双开关组合 |
| 运维 | 修改仓库根目录 `docs/tech/monitoring.md` | 开关、查询、统计、诊断、回滚 |

### Task 1：建立可核对调用次数的回环基线

**文件** `tests/smoke/{apm-fixture,apm-native,apm-ai,apm-ai-worker}.mjs`。

- [x] 在 `apm-native.mjs` 注册 `ai` 场景，动态导入 `apm-ai.mjs` 的 `runAi(): Promise<void>`。先写 APM 关闭的请求测试，运行 `node apps/agent/tests/smoke/apm-native.mjs ai`，确认缺少场景实现而失败。
- [x] 扩展 `withApmFixture(options, exercise)` 的可选 `aiOrigin`。由父进程启动模拟 OpenAI 兼容端点，记录请求数，返回固定模型 `unit-test`、文本 `OK`、输入 11 和输出 7。用 finally 清理服务和子进程。保留原有采集和其他场景。
- [x] 子进程在 APM 初始化后动态导入 `apm-ai-worker.mjs` 的 `mountAiRoutes(app, aiOrigin): Promise<() => Promise<void>>`。通过 `@ai-sdk/openai-compatible` 创建模型。分别实现 `/ai/direct` 调 `generateText` 和 `/ai/agent` 调注册 Agent 的 `generate`。回收 Mastra 观测后再关闭 SDK。源码与产物均从项目原有入口加载各自的适配器。
- [x] 复跑 `node apps/agent/tests/smoke/apm-native.mjs ai`。断言 `assert.deepEqual(replies, ['OK', 'OK'])`、`assert.equal(attempts.length, 2)`、`assert.equal(result.spans.length, 0)`，接收端为零批次。保留相同请求供后续开关对照。
- [x] 提交 `test(agent): 建立 AI 调用与用量的回环测试基线`。

### Task 2：按需注册 ESM 钩子并同时启用两种插桩

**文件** `src/observability/{ai-hooks,ai-hooks.test,arms,arms.test}.ts`、`tests/smoke/apm-ai.mjs`。

- [x] 更新 `arms.test.ts` 原先关闭 Mastra 的断言。测试正常和注册失败两种配置。用 `ai-hooks.test.ts` 验证同一模块重复调用只注册一次，注册抛错只告警一次且不回显异常。每个测试隔离模块缓存，不在 Vitest 主进程安装真实钩子。
- [x] 扩展 `runAi()`，在 `source: true` 和 `source: false` 下分别开启 APM，根采样 100%。对每个独立请求找到真实服务端 Span，沿父 ID 验证模型 Span 的归属。直接调用至少有模型 Span，Agent 调用还要有 `agent_run` 和 `model_inference`。
- [x] 运行 `pnpm --filter agent test src/observability` 与 `node apps/agent/tests/smoke/apm-native.mjs ai`，预期旧实现没有 AI 模型 Span。不能将 HTTP 出站 Span 算作成功。
- [x] 新增 `registerAiHooks(): boolean`，内部使用 `node:module` 的 `register('@loongsuite/cms_node_sdk/import-hooks', import.meta.url)`，缓存成功或失败。失败返回 false，输出一次 `APM_AI_HOOK_INIT_FAILED`。在现有 `createArmsTelemetry` 构造 SDK 前调用。保持 `bootService` 和适配器的对外入参不变。
- [x] 将 `armsOptions` 增加第二参数 `aiEnabled: boolean`，调用方显式传入注册结果。保留先全关后选择启用的顺序。以下断言定义有效配置，失败时两个插件的 `enabled` 均为 false，原先开启的插件保持启用。

```ts
expect(options.instrumentations).toMatchObject({
  mastra: { enabled: true, contentCapture: { mode: 'none' } },
  vercel_ai: { enabled: true, captureContent: 'NO_CONTENT', emitEvents: false },
  openai: { enabled: false },
  pg: { enabled: false },
})
expect(options.content?.genai?.enabled).toBe(false)
```

- [x] 运行 `pnpm --filter agent test src/observability`、`pnpm --filter agent typecheck`、`pnpm --filter agent build`、`node apps/agent/tests/smoke/apm-native.mjs all`。预期两个入口真实命中，现有 HTTP、日志和运行时场景全部通过。记录 Node 26 的 DEP0205 提示，不屏蔽全局警告。
- [x] 提交 `feat(agent): 按需加载 Mastra 和 Vercel AI 自动插桩`。

### Task 3：验证用量、重复采集与正文边界

**文件** `tests/smoke/{apm-ai,apm-ai-worker,apm-fixture}.mjs`。若存在真实导出缺口，在 `src/observability/arms.ts` 接入最小策略，配套测试写在 `arms.test.ts`。网络策略只在确认网络字段归类有误时修改 `http-policy.ts` 及同名测试。

- [x] 在子进程的现有测试 SpanProcessor 中添加状态、事件、链接和插桩来源快照。父进程检查解压后的全部批次，包含被现有接收端归为 metadata 的日志路径。仅在测试中解析 SDK 实际导出格式，按框架、模型、模型层级、输入输出区分序列，识别累计或增量语义。不能只用字符串搜索确认指标存在。
- [x] 对直接、Agent、混合三组负载分别核对增量。输入输出是 Token 直方图的 sum，调用数取模型层计数器。先以改变一次模拟响应的用量做负对照，确认断言确实失败，再恢复固定样本。

```js
assert.deepEqual(direct, { calls: 1, input: 11, output: 7 })
assert.deepEqual(agent, { calls: 1, input: 11, output: 7 })
assert.deepEqual(combined, { calls: 2, input: 22, output: 14 })
```

- [x] 检查模型层 `gen_ai.client.calls.count`、`gen_ai.client.token.usage`、`gen_ai.client.operation.duration` 及平台映射。每个固定请求仅有一个模型推理记录。若模型层指标缺失或无法区分层级，先确认上报名称映射与导出周期，明确未满足的验收项，不能用 Span 属性代替导出值。若重复，用隔离进程分别只开一种插件，定位框架层级或真实重叠。仅使用经过验证的公开配置消除重叠。独立调用和多轮用例必须同时通过。
- [x] 加入提示词、系统指令、回复、工具输入输出、API Key、URL 查询值和供应商错误的独立合成标记。对所有导出批次、Span 快照和终端日志断言 `assert.ok(!payload.includes(marker))`。负对照仅用合成数据，不提交故意泄露的配置。确认原始凭据不进入指标维度，保留必要的模型、耗时与错误分类。
- [x] 运行 `pnpm --filter agent build && node apps/agent/tests/smoke/apm-native.mjs ai`。若出现缺口，先保留失败用例再修复并复跑。不能以关闭某一路、伪造用量或放宽断言交付。若 SDK 限制需引入新依赖或自建导出通道，记录实测差异并单独评审。
- [x] 提交 `test(agent): 核验模型调用计数、Token 用量及正文过滤`。若含生产修复，使用 `fix(agent)` 并按实际修复写主题。

### Task 4：覆盖流式、工作流与失败场景

**文件** `tests/smoke/{apm-ai,apm-ai-worker,apm-fixture}.mjs`。核对 `src/api/routes/chat.ts`、`src/mastra/workflows/knowledge-doc-generator.ts`、`src/services/{conversation/suggestions-service,retelling/assessment}.ts`，不向这些业务入口加入探针代码。

- [x] 先为模拟服务添加下表断言，运行 `node apps/agent/tests/smoke/apm-native.mjs ai` 确认缺少对应场景，再实现回环 SSE、工具、工作流、失败及取消响应。在源码子进程中动态导入并运行 `generateWelcomeSuggestions`、`assess`、`createKnowledgeDocGenerator`。模拟响应按实际业务 schema 构造。聊天走 `handleChatStream`，工作流步骤调用临时 Agent。构建产物复用同一组回环响应，保持 worker 在 SDK 启动之后才加载框架。
- [x] 分别对照 APM 关闭与开启时的响应、可见分片顺序、取消行为、网络次数及工具执行次数。取消靠已到达的首个分片触发，重试由固定响应驱动。禁止使用固定等待时间代替结束条件。

| 场景 | 通过条件 |
| --- | --- |
| 推荐问题与复述评估 | 两个服务各自解析出合法结果并生成模型记录，复述用合成转写标记验证云端正文过滤 |
| 流式正常、首段后取消、流式报错 | 首段不被缓冲，无重复消费。能正常结束、清理或在限定时间退出。无 usage 时不伪造 Token |
| 工具执行一次、模型两轮 | 工具仅运行一次，两次模型调用，固定用量合计 22/14。不得合并两轮 |
| 工作流步骤内临时 Agent | 工作流与步骤可辨认，模型记录可追溯到对应执行。验证实际上下文，报告任何缺失 |
| 失败与重试 | 一次不可重试错误保留失败状态与错误指标。一次 429 后成功有两次网络尝试，业务只结算一次 |
| 并发和采样 | 两个不同 `traceparent` 无交叉归属。根 0%、未采样父级不强制留链，采样父级按原策略继承。记录未采样时指标实际行为 |

- [x] 执行 `pnpm --filter agent test`、`pnpm --filter agent build`、`node apps/agent/tests/smoke/apm-native.mjs all`。确保现有 `scripts/telemetry-smoke.mjs` 中 120 秒子进程预算能容纳新增验收。必要时将 AI 场景独立调用并单设超时，避免重复执行。
- [x] 提交 `test(agent): 覆盖 AI 流式调用、工作流和采样隔离`。

### Task 5：验证 Studio 共存与故障隔离

**文件** `tests/integration/observability/ai-apm.integration.ts`、`tests/smoke/telemetry.smoke.mjs`。复用 `tests/helpers/{isolated-storage,observability}.ts` 和回环接收端。

- [x] 在隔离进程内先初始化 APM，再动态导入依赖 Mastra 的测试辅助模块。按规格的四种开关组合各运行一次合成模型请求。先在缺少云端连接的对照进程中确认双开断言会失败，再接入回环端点。使用现有测试库随机 schema，禁止引用开发库。
- [x] 同时核对模型实际调用次数、云端接收端和 PostgreSQL 记录。双开时 `assert.equal(modelCalls, 1)`，两个目的地各有预期信号。本地关闭时无 Studio 写入。云端关闭时不注册钩子。验证 Studio 的敏感字段过滤、关闭刷新和观测库暂不可用时的既有降级逻辑。
- [x] 补强 `checkBootstrap()` 的缺包和无效配置场景。注册失败时原有网络插桩仍工作，SDK 加载失败时服务继续启动，业务异常原样传播且启动一次。复用已有启动和停机上限测试。
- [x] Docker 可用时运行 `pnpm db:test:up` 和 `pnpm --filter agent test:mastra-pg`，预期专用 5433 测试库上的新旧用例全部通过。只在本次启动了测试容器时执行 `pnpm db:test:down`。
- [x] 提交 `test(agent): 验证 AI 插桩与 Mastra 本地观测独立运行`。

### Task 6：更新操作手册并完成验收

**文件** 仓库根目录 `docs/tech/monitoring.md`，以及根据实测开销调整的 `src/observability/ai-hooks.ts` 和 `ai-hooks.test.ts`。

- [x] 更新采集表和原来关闭 AI 的描述，说明两种框架、正文策略、插件加载失败、采样和回滚。列出实际观测到的指标名、模型维度、单位及 Token 查询口径，明确 HTTP 尝试、业务操作和模型调用的区别。
- [x] 运行 `pnpm --filter agent test`、`pnpm --filter agent typecheck`、`node --test scripts/telemetry-env.test.mjs` 和 `node scripts/telemetry-smoke.mjs`。预期后端、浏览器和 Electron 既有验收均通过。核实开发和构建入口的 SDK 加载顺序及非 APM 环境可用性。
- [x] 同机同负载对照接入前版本与双插件版本，记录 Node 版本、样本数、冷启动、首段延迟、内存、指标序列数和上报字节量。按规格记录差异、残余风险和未执行项。只保留汇总结果。
- [x] 若有获授权的测试应用，使用合成聊天和推荐请求核对云端链路、模型计数、错误和 Token。记录时间窗与采样配置，禁止提交凭据、正文及原始载荷。未实测时将云端验收单列为未验证。
- [x] 运行 `pnpm exec prettier --check docs/tech/monitoring.md` 和 `git diff --check`，预期退出码为 0。提交 `perf(agent): 限制 AI 插桩加载范围并补充监控验收指南`。

## 执行与验收记录

### 本地验证

- `node scripts/telemetry-smoke.mjs` 全程通过，包含后端、Web 和 Electron。另在临时接收端验证了先初始化 APM，再导入完整后端入口并关闭 SDK，分别覆盖 Node 26 的 tsx 源码和 Node 24 的构建产物。
- 后端单元测试 339 项、环境配置测试 5 项、专用 PostgreSQL 测试 25 项均通过。后端类型检查及构建通过。Node 24.16.0 和 26.8.1 均通过原生插桩验收。Node 26.8.1 会提示 `module.register` 弃用警告 `DEP0205`，升级 SDK 时需复验加载方式。
- 回环接收端实测，直接调用和 Mastra Agent 各推理一次，合计输入 22、输出 14 个 Token。工具场景两轮推理只执行一次工具。并发四次调用保留两条采样链路，模型指标仍记录四次，输入 44、输出 28。流式取消、失败重试、工作流挂起恢复和本地观测开关组合均已覆盖。
- **阿里云控制台未验证**。本次没有指定获授权的云端测试应用。测试仅使用合成数据和本机接收端，未核对云端入库、指标映射和看板展示。

### 资源开销

在同一台开发机上用 Node 24.16.0、100% 根采样、回环模型与接收端，交替启动接入前版本和双插件版本的测试进程各 3 次。每个进程顺序执行 5 个 `handleChatStream` 请求。下表为各版本中位数，首段延迟包含每个进程的首个请求，共 15 次。其余项目各取 3 次。

| 测量项 | 接入前 `708e739` | 限定加载范围后 |
| --- | ---: | ---: |
| 启动至服务就绪 | 504 ms | 1,005 ms |
| 发起请求至首段正文 | 6 ms | 11 ms |
| 5 次请求后的进程 RSS | 323 MiB | 493 MiB |
| 指标序列数（按名称与标签组合去重） | 273 | 409 |
| 5 次请求期间全部上报请求体字节数（不含请求头） | 7,879 | 11,922 |

未限定 ESM 钩子范围时，冷启动约 2,093 ms，RSS 约 658 MiB。将加载范围收窄到 AI 与已启用的日志库后，冷启动仍比接入前多约 501 ms，RSS 多约 170 MiB。新增 ESM 入口时须复验插桩命中情况。这组小样本用于识别资源回归，部署前仍需按实际容器内存和负载评估容量。
