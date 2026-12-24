# 后端 APM 自动插桩实现计划

> **面向代理式工作者：** 使用 superpowers:executing-plans，按项目约定在当前工作区内联执行。逐项勾选，完整计划每个任务单独提交。

**目标：** 让阿里云原生采集后端网络与运行时指标，保留应用业务语义，能区分服务端、外部依赖与业务失败。

**架构：** NodeSDK 负责自动 Span、标准指标、上下文和导出。适配器配置过滤与属性策略，Hono 保留请求编号，复述流在调用供应商的边界记录识别结果。

**技术栈：** TypeScript、Node.js、Hono、@loongsuite/cms_node_sdk 1.0.13、ws、Vitest、node:test。

**规格：** [后端 APM 自动插桩与业务观测设计](../specs/2026-12-24-backend-apm-instrumentation-design.md)

## 全局约束

- 路径除特别说明均相对 `apps/agent/`，命令从仓库根目录执行。先阅读规格。各任务只暂存本任务文件，运行 `git diff --cached --check` 后按建议提交。不要提交本机配置、原始载荷或凭据。
- 仅服务端启动器加载 SDK，保持现有环境变量、parent-based 采样、关闭与失败降级、两秒停机刷新上限。仅开启 `http` 双向、`undici`、`runtime`。不覆盖默认 500 ms 慢阈值或 HTTP 错误判定。保留业务埋点和 RUM 关联，禁止手写标准请求及运行时指标。
- 测试先红后绿。只用虚拟凭据和回环服务，不向真实供应商发送自动化测试数据。网络测试的请求端、被测后端、模拟依赖和接收端分离，只有被测后端加载 SDK。不得改写生产网络函数或读取 SDK 私有状态。凭据进入任何观测载荷均视为失败。
- 验证实际行为和最终导出物。构建后再运行依赖 `dist` 的测试。主机运行时和部署用 Node 24 均需验证插件加载顺序。没有环境的检查标为待验证。每个提交保持现有测试可运行。

- [设计规格](../specs/2026-12-24-backend-apm-instrumentation-design.md)是每个任务的验收依据。首次运行 `pnpm --filter agent test src/observability src/api/http-telemetry.test.ts` 和 `pnpm --filter agent typecheck` 并记录基线。任务 1 创建夹具，2 提供配置，3 和 4 顺序接入，5 复用原业务接口，6 汇总验收。

## 审查重点

1. Hono 内存请求绕过 Node HTTP，手动 Span 会掩盖自动插桩失效。任务 1、3。
2. URL 原文、异常事件、指标标签与上报路径可能携带密钥。任务 2、3、4。
3. 出站重复计数、采样继承、请求签名或流式取消行为改变。任务 3、4。
4. WebSocket 关闭竞态导致重复结算、错误归因或改变配额。任务 5。
5. 仅凭采集日志或出口 200 宣告控制台成功。任务 6。

## 文件与依赖

| 所有者 | 路径 | 责任 |
| --- | --- | --- |
| 启动与适配 | `src/observability/{bootstrap,arms,debug}.ts` | 可选加载、插件装配、进程生命周期、调试输出 |
| 采集策略 | 新增 `src/observability/http-policy.ts` | 请求分类、指标路径规则、HTTP 和 Undici Hook，独立于 Hono |
| 请求关联 | `src/observability/telemetry.ts`、`src/api/http-telemetry.ts` | 由业务侧调用小接口绑定请求号，SDK 类型只在适配层 |
| 业务语义 | `src/observability/{operation,signals}.ts`、`src/api/routes/retelling-stream.ts` | 供应商终态、受控维度和现有指标 |
| 验收 | `tests/smoke/`、`tests/integration/api/`、根目录 `scripts/telemetry-smoke.mjs` | 独立进程、实际导出、业务协议与跨端回归 |

---

### Task 1：搭建真实请求验收环境并接入 Runtime

**文件** 修改 `src/observability/arms.ts`、`arms.test.ts`、`bootstrap.test.ts`，新增 `tests/smoke/apm-fixture.mjs` 和 `tests/smoke/apm-native.mjs`。

**接口** 测试夹具提供 `withApmFixture(options, exercise): Promise<void>`。参数含采样率、APM 开关和启动方式。回调获得回环请求入口、模拟依赖地址、等待指定批次的函数与分信号解压的报告。命令入口为 `node apps/agent/tests/smoke/apm-native.mjs runtime`，后续追加 `inbound`、`outbound`、`all` 场景。

- [x] 用隔离子进程、随机端口和模拟接收端启动真实 SDK。复用生产 `armsOptions` 和启动顺序，使用仅测试注入的 `collectorEndpoint`、虚拟 License 和 public 策略，不新增生产变量。测试驱动进程持有服务和回收逻辑，异常时也关闭子进程和定时器。
- [x] 写 `runtime emits process, V8, GC and loop samples`。跨至少两个收集周期运行负载，用测试子进程 `--expose-gc` 触发 GC，等待含对应指标的批次并设总超时。计数器启动心跳不算运行时样本。运行 `pnpm --filter agent build && node apps/agent/tests/smoke/apm-native.mjs runtime`，预期当前缺少 Runtime 指标。
- [x] 在 `armsOptions` 中显式启用 `runtime` 和进程、V8、GC 采集，沿用事件循环默认分辨率。保持 `metricEnableRuntimeStats: false`，该项控制指标组件内部统计。其余插件仍关闭。确保禁用、初始化失败和退出后无继续发送。
- [x] 复跑上述构建与场景，再运行 `pnpm --filter agent test src/observability`。检查真实指标族、退出码和泄漏的活动句柄。实际部署的 Node 24 可在项目已有部署镜像环境进行复验。后续任务复用同一夹具。
- [x] 提交 `feat(agent): 接入 Node.js 运行时自动监控`。

### Task 2：定义双向 HTTP 与 Fetch 的采集及凭据策略

**文件** 新增 `src/observability/http-policy.ts`、`http-policy.test.ts`，核对 `src/api/http-telemetry.ts`、`src/observability/debug.ts` 和已安装 SDK 的 README、HTTP/Undici 实现。此步不打开生产网络插件。

**接口** `networkPolicy(): Pick<NodeSDKConfiguration, 'metrics' | 'requests' | 'instrumentations'>` 仅提供网络插件配置和规则。调用方逐插件合并。复用上报目标判定，不让调试模块反向控制采集。

- [x] 建立输入矩阵。覆盖普通业务、未列入旧白名单的业务、OPTIONS、健康检查、SDK 自身、会话与文档 ID、模型与搜索、URL 用户信息、大小写混合及编码的凭据参数、签名路径、无法解析的地址。断言处理前后业务 URL、请求头和正文完全一致。
- [x] 运行 `pnpm --filter agent test src/observability/http-policy.test.ts`，确认未实现时不能拦截凭据。实现方向独立的 `ignoreIncomingRequestHook`、`ignoreOutgoingRequestHook` 和 Undici `ignoreRequestHook`。排除自身流量时匹配接收端和用途，不能屏蔽所有阿里云业务域名。常规请求默认纳入。
- [x] 使用 `metrics.interface.pathNormalizationRules` 描述动态段，按具体到一般排序。Trace 另用 HTTP 的初始属性及请求、响应结束 Hook，Undici 的 `startSpanHook`、`requestHook` 和响应 Hook。对 URL、target、path、query、route、名称等逐一验证，不依赖 `redactedQueryParams` 单独处理入站。禁止额外捕获鉴权头。不能安全表示的凭据路径在创建前排除。
- [x] 复跑策略测试和 `pnpm --filter agent typecheck`。确认普通依赖保留目标服务，测试值不会从名称和属性暴露。异常路径的最终载荷由任务 3、4 验证，不能以 Hook 单测代替。
- [x] 提交 `feat(agent): 定义网络自动插桩的采集与凭据保护策略`。

### Task 3：用原生入站插桩替代手动 Server Span

**文件** 修改 `src/observability/{arms,telemetry}.ts`、`arms.test.ts`、`src/api/http-telemetry.ts` 及其测试、`tests/integration/api/http-telemetry.integration.ts`、`tests/smoke/{apm-native,apm-fixture,telemetry.smoke,telemetry-export}.mjs`。核对 `src/api/server.ts`、`src/observability/bootstrap.ts` 及根目录 `apps/web/scripts/telemetry.browser.mjs`。

**接口** 用 `Telemetry.bindRequest(requestId: string): void` 替代 `http.run/complete`，空实现无副作用。保留 `httpTelemetry(telemetry)`、`requestContext(req)` 和 `createProbe()` 返回的可调用对象及 `close()`。依赖任务 1 的夹具和任务 2 的策略。测试驱动进程用 IPC 获取服务进程的 Span 摘要，浏览器探针只转发测试追踪头。

- [x] 写 `inbound` 场景。真实 Node 监听端口接入 Hono 中间件，发出带父链路的聊天 POST、并发动态路径、慢流、500、404、预检、健康检查和断连请求。先运行 `pnpm --filter agent build && node apps/agent/tests/smoke/apm-native.mjs inbound`，预期缺标准请求指标。对单个请求和对应批次分别断言，不能按收到的批次数替代实际调用次数。

```js
// 仅筛选这次请求的服务端 Span，独立核对标准指标批次。
assert.equal(serverSpans.length, 1)
assert.equal(serverSpans[0].attributes['flp.request_id'], requestId)
assert.equal(serverSpans[0].parentSpanContext.spanId, remoteParentId)
assert.ok(metrics.includes('arms_rpc_requests_count'))
assert.ok(metrics.includes('arms_rpc_requests_seconds'))
```

- [x] 重写 `createProbe`，通过回环请求查询已结束的 Server Span，按请求号关联，保留返回的 `requestId/traceId/parent`。让 `checkSampling()` 验证有效父级、未采样父级、非法父级和独立根采样。迁移 `telemetry-export.mjs` 中的手动 HTTP 驱动，保留业务指标、分桶、请求号和敏感值断言。原有禁止所有 socket 的模拟器仅用于纯业务导出，真实 HTTP 交给新夹具。
- [x] 在同一提交中启用 HTTP 入站并删除 `httpObserver`、`SafeHttp`、手动父级提取、重复状态及结束逻辑。暂设 `disableOutgoingRequestInstrumentation: true` 至任务 4。保留请求号原适用范围、WeakMap、CORS 和响应头。调用 SDK 当前上下文获取 Span 并绑定编号，禁止自行结束自动 Span。追踪异常、未采样或无活动 Span 时业务仅执行一次。
- [x] 核对测试中对 `http` 禁用的旧断言及所有 `Telemetry` 替身。验证 `X-Request-Id` 不接受调用者伪造、并发不串号、流不被预读。保留开发终端的采样和请求关联提示，不打印 URL、编号或请求内容。
- [x] 重跑构建和 `inbound`。每个被采样的正常请求只有一个 Server Span。断言实际 HTTP 批次含 `arms_rpc_requests_count`、`arms_rpc_requests_seconds`，按请求增量验证 500 错误、慢请求与动态路径聚合。未采样仍计数。确认签名、密码、Cookie 等测试值不在解压后的业务载荷、指标、错误事件或日志中。
- [x] 运行 `pnpm --filter agent exec node --import tsx --test tests/integration/api/http-telemetry.integration.ts`、`node apps/agent/tests/smoke/telemetry-export.mjs` 和 `node --input-type=module -e "const m = await import('./apps/agent/tests/smoke/telemetry.smoke.mjs'); await m.checkBootstrap(); await m.checkSampling()"`，预期全部通过。
- [x] 提交 `refactor(agent): 由 HTTP 插桩接管服务端请求追踪和统计`。

### Task 4：开启出站 HTTP、HTTPS 和 Undici

**文件** 修改 `src/observability/{arms,http-policy}.ts`、对应单测、`tests/smoke/{apm-native,apm-fixture}.mjs`。核对 `src/mastra/models/model.ts`、`src/main.ts`、`src/mastra/tools/bailian-search.ts`，复用实际 Fetch 调用路径。

**接口** 使用 `networkPolicy()` 的客户端配置和 `withApmFixture`，不新增业务客户端包装器。

- [x] 写 `outbound` 场景，模拟 Node HTTP/HTTPS、模型 SSE 和搜索 Fetch，覆盖重试、重定向、401、500、超时、取消、断流。HTTPS 使用隔离测试证书，禁止全局关闭证书校验。运行 `pnpm --filter agent build && node apps/agent/tests/smoke/apm-native.mjs outbound`，预期缺客户端数据。按单次尝试断言，禁止把 SDK 的上传请求混入供应商统计。

```js
assert.equal(clientSpans.length, upstreamAttempts.length)
assert.ok(upstreamAttempts.every(attempt => attempt.authMatched))
assert.equal(decodedPayloads.some(body => body.includes(secretSentinel)), false)
assert.equal(debugOutput.includes(secretSentinel), false)
```

- [x] 开启 HTTP 出站和 `undici`，应用各自的过滤与脱敏 Hook，保留 Runtime 和入站配置。验证真实供应商客户端走到相应插件。检查客户端 Span 的目标、父链路、状态与耗时，禁止第二次手工注入追踪头。签名、鉴权、流读取与取消行为需和关闭 APM 时一致。
- [x] 复跑 `outbound`。每个受监控的网络尝试只有一个 Client Span，重试不重复结算聊天操作。确认指标有客户端维度，接收端流量不自追踪。检查上游实际收到所需的虚拟鉴权值，但上报载荷和日志无这些值。主动构造异常消息携带测试密钥，覆盖跳过结束 Hook 的分支；无法安全覆盖时按规格处理并记录缺口。
- [x] 运行 `pnpm --filter agent test src/observability src/api/http-telemetry.test.ts` 及 `pnpm --filter agent typecheck`，确认其他插件和正文采集仍关闭。
- [x] 提交 `feat(agent): 自动观测出站 HTTP 与模型和搜索请求`。

### Task 5：补充 WebSocket 语音供应商观测

**文件** 修改 `src/api/routes/retelling-stream.ts`、`src/observability/{operation,signals}.ts` 及单测。新增 `src/observability/speech-operation.ts` 和对应单测。扩展 `tests/integration/api/retelling-stream.integration.ts`。核对 `src/services/speech/{types,index,socket}.ts`。

**接口** 增加操作值 `speech.recognize`、可选维度 `provider: 'bailian' | 'volcengine'`。由路由调用 `observeSpeech(handle: OperationHandle)`，返回 `event(type: 'done' | 'error', code?: SpeechErrorCode): void` 和 `stop(outcome: 'cancelled' | 'interrupted'): void`。错误类型在路由侧从现有 SpeechEvent 提取，限五种错误码。观测层使用自身的字面量联合，避免从观测层反向依赖语音服务。

- [x] 写 `speech settles once`。覆盖同步失败、ready 后失败、done 后保存失败、取消与错误竞态、未调用供应商。运行 `pnpm --filter agent test src/observability`，预期缺少供应商操作和维度。在单测中让 done 后紧跟 abort，在集成测试中另验保存失败。

```ts
observer.event('done')
observer.stop('interrupted')
expect(sink).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
  operation: 'speech.recognize', provider: 'bailian', outcome: 'succeeded',
}))
```

- [x] 将复述操作号复用于识别 Span。在 `deps.openSpeech` 前启动业务计时，终态在转交原有回调前记录。同步抛错按网络失败处理并维持原流程。沿用父操作的主动取消、身份变化和停机原因计 cancelled，意外断连计 interrupted。正常 pause、segment 均等待 done。不能以 `finish()` resolve 或握手成功代替 done。
- [x] 在 operation 结算中显式传递受限 provider。复用 `flp.operation.total`、`flp.operation.duration`、`flp.failure.total`，仅语音识别附加 provider，Span 标记 `flp.provider`。为识别操作增加阶段 `recognition`，将 auth、timeout、network、provider、protocol 分别映射到 `SPEECH_AUTH`、`SPEECH_TIMEOUT`、`connection`、`provider`、`SPEECH_PROTOCOL`，禁用原始帧、密钥、音频与转写。复跑单测，验证原七种操作标签不变。
- [x] Docker 可用时运行 `pnpm db:test:up`，确认独立测试库 5433。执行 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/retelling-stream.integration.ts tests/integration/api/guest-speech.integration.ts`。两家模拟上游都应通过，确认协议、配额和终态无回归。仅在本任务启动测试库时执行 `pnpm db:test:down`。
- [x] 提交 `feat(agent): 记录实时语音识别供应商的耗时和结果`。

### Task 6：接入回归入口并更新排查手册

**文件** 修改根目录 `scripts/telemetry-smoke.mjs`、`docs/tech/monitoring.md`，核对 `apps/agent/tests/smoke/apm-native.mjs`、`apps/agent/scripts/build-backend.mjs` 和 `apps/agent/dev/backend.ts`。

**接口** `node apps/agent/tests/smoke/apm-native.mjs all` 串行运行前三个场景，每场独立进程，任何检查失败返回非零。全量冒烟在 agent 构建后调用该入口。

- [x] 在未接入前验证全量脚本遗漏新场景。接入后在临时测试夹具中使一个场景返回非零，核实总入口随之失败，再恢复正常夹具。保留原有 Web/Electron 关联、禁用与撤销测试。
- [x] 运行 `pnpm --filter agent typecheck`、`pnpm --filter agent test`、`node --test scripts/telemetry-env.test.mjs`、`node scripts/telemetry-smoke.mjs`。全量脚本会重建产物，需可启动浏览器及 Electron。确认未加载 SDK 时可用，启用时无重复 Span、无递归、无凭据，停机不挂起。
- [x] 更新手册的采集范围、时序图、流式耗时、默认阈值、语音口径、调试示例及回退章节，移除旧的手动 HTTP 生命周期描述。运行 `pnpm exec prettier --check docs/tech/monitoring.md`。
- [x] 独立记录云端验收。使用已授权的测试应用和合成输入，完成聊天、搜索、复述和一个受控失败。记录版本、时间窗、采样率及实例，按规格对照六个视图，核对同等负载下 CPU、内存、指标系列量和上报量。若无授权或看不到控制台，只记录已取得的本地证据和待验证项。
- [x] 提交 `test(agent): 纳入原生插桩回归并更新监控验收手册`。

## 执行与验收记录

- **本地验证** 在 Node 24.16.0 和 26.8.1 使用 SDK 1.0.13、隔离接收端和模拟服务，验收运行时指标、入站、出站、取消、错误标签和动态路径。完整回归还覆盖 Web 和 Electron 的链路关联及撤销授权。语音验证使用独立测试库和两个模拟上游。
- **实施调整** 语音任务独立于出站插件，在排查 Undici 错误标签期间先完成。实测 ESM 导入钩子会遗漏 Node 内置模块的出站调用，改为 SDK 启动后同步内置模块导出。错误标签和 Span 异常分别脱敏，未新增依赖。复述和识别分别结算，复述本地空闲超时只中断未完成的识别。
- **云端待验** 尚未取得本次变更的阿里云控制台证据。原截图只反映旧版手动链路。上线前按[监控手册](../../tech/monitoring.md#调用链有数据实体详情仍为零)记录版本、时间窗、实例和采样率，核对六个视图，并对比同等负载下的资源占用、指标系列数和上报量。
