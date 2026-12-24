# 后端 Mastra 与 Vercel AI 自动插桩设计

2026-12-24 · 已确认 · [实施计划](../plans/2026-12-24-backend-ai-instrumentation.md)

## 目标与范围

一次聊天可能包含多轮推理、工具执行和网络重试。开发者需要从同一条请求链路辨认慢在哪一步，区分业务操作、模型调用和网络尝试，并核算模型调用次数、错误、耗时和 Token 用量。推荐问题和复述评估直接调用 AI SDK，也要能查到。

按已选方案同时启用阿里云 Node.js 探针的 `mastra` 和 `vercel_ai`。本设计更新[后端 APM 设计](2026-12-24-backend-apm-instrumentation-design.md)中关闭 AI 插桩的决定。继续使用一个 SDK、现有 APM 连接、采样、上报和停机机制。保留 HTTP、Undici、Runtime、日志关联与 `flp.*` 业务指标。保留 500 ms HTTP 慢请求阈值。数据库插桩、OpenAI 官方 SDK 插桩和其他 AI 插件继续关闭。

本期不上传 AI 正文，不计算金额，不新增日志上报或客户端采集，不迁移 PostgreSQL，也不引入第二套探针、供应商 SDK 或手写 AI 标准指标。

## 覆盖范围与设计依据

| 实际调用路径 | 主要观测来源 | 验收信号 |
| --- | --- | --- |
| [流式聊天](../../../apps/agent/src/api/routes/chat.ts)经 `handleChatStream` 运行已注册 Agent | Mastra | 请求、Agent、步骤、模型、实际发生的工具调用可以关联。保留首段非空文本耗时 |
| [知识文档](../../../apps/agent/src/mastra/workflows/knowledge-doc-generator.ts)在工作流中临时创建 Agent | Mastra 工作流与实际模型调用路径 | 能区分工作流、执行步骤和模型调用。单独验证临时 Agent 的上下文传递，不能用注册 Agent 代替 |
| [推荐问题](../../../apps/agent/src/services/conversation/suggestions-service.ts)和[复述评估](../../../apps/agent/src/services/retelling/assessment.ts)调用 `ai.generateText` | Vercel AI | 即使没有 Mastra Agent，也能看到模型、耗时、结果和可用的 Token 数 |
| 访问兼容模型网关、超时与重试 | 原有 HTTP / Undici | 每次实际网络尝试各自记录。现有 URL、凭据和异常过滤继续生效 |

仅开 Mastra 会遗漏直接调用。仅开 Vercel AI 缺少 Mastra 工作流和 Agent 上下文。当前[模型工厂](../../../apps/agent/src/mastra/models/model.ts)使用 `@ai-sdk/openai-compatible`，接口兼容并不要求启用 `openai` 插件。

[阿里云支持列表](https://help.aliyun.com/zh/arms/application-monitoring/developer-reference/node-js-components-and-frameworks-supported-by-arms-application-monitoring)说明框架能力。以仓库锁定的 `@loongsuite/cms_node_sdk@1.0.13`、`@mastra/core@1.87.0`、`@mastra/observability@1.25.1`、`ai@7.1.1` 和真实执行结果为准。当前探针的 Vercel AI 版本匹配范围为 `>=4.0.0 <8`。

### 已有证据与边界

- 在本机 ESM 进程中，仅打开 Mastra 插件时已有 Observability 实例没有获得 Bridge。加载 `@loongsuite/cms_node_sdk/import-hooks` 后，同一实例获得了 `ARMSMastraBridge`。
- Node 24.16.0 中使用项目模型工厂和模拟响应，每次返回输入 11、输出 7。一次直接 `generateText` 和一次注册 Agent 的 `generate` 各产生一个 `chat` Span。后者的 `model_inference`、`model_step`、`agent_run` 同时带有 11/7。Node 26.8.1 在未提供本地 Observability 实例时也观察到了模型 Span。
- 以上是内存中的非流式探测，尚未验证完整应用、流式、工作流、导出聚合值或云端面板。Node 26.8.1 对 `module.register()` 提示 DEP0205，Node 24 是部署验证基线。保留警告并记录兼容范围，不能直接把异步 loader 当成同步 `registerHooks()` 使用。

## 启动与职责

沿用后端现有分层，在 `apps/agent/src/observability/` 内完成集成。开发入口和构建后的启动器共用 [bootService](../../../apps/agent/src/observability/bootstrap.ts)。SDK 配置、ESM 钩子及其生命周期只归后端 APM 适配层管理。业务代码不引用阿里云 SDK。

1. 先由 `readApmConfig` 校验总开关、后端开关、部署模式和凭据。无有效配置时不注册 loader、不加载探针。Studio、迁移、Web 和 Electron 的启动参数不变。
2. 在有效配置的动态初始化分支中，按进程注册一次官方 ESM 钩子。注册发生在可选适配器加载后、构造 NodeSDK 和首次导入 `ai`、`@mastra/core`、`@mastra/observability` 之前。使用相对当前模块的解析基址，兼容 pnpm。禁止全局修改 `NODE_OPTIONS` 或引入会另启 SDK 的预加载入口。
3. 在[现有插件配置](../../../apps/agent/src/observability/arms.ts)默认关闭列表之后显式启用两项。沿用 `remoteConfig.mode=local`、`openTelemetryCompatibility.enabled=false`。不强制覆盖调用方的遥测选择，不替换已有 tracer。启动成功后才动态导入后端。
4. 钩子注册失败时输出一次不含原始异常的固定警告，两项 AI 插桩一起关闭，继续尝试已有 APM。SDK 初始化失败仍由 `bootService` 降级为空实现。业务模块自身的加载失败按原错误传播，不重复启动服务或重放请求。探针静默未命中的情况由真实调用验收识别。
5. 保持原有两秒 APM 关闭等待上限。钩子的有效期是当前进程，热重启由新进程重建。禁用配置后需重启。注册后的模块兼容问题应回滚版本，不能承诺在同一进程卸载钩子。

### 云端与本地观测独立

建议沿用现有部署开关，两个 AI 插件随有效后端 APM 一起开启。无需新环境变量。`TELEMETRY_DEBUG` 只控制调试输出。下表中的本地开关是 `BACKEND_OBSERVABILITY_ENABLED`，仅控制 Mastra 观测库存储。

| 后端 APM 有效 | 本地开关 | 预期行为 |
| --- | --- | --- |
| 否 | 关闭 | 无云端探针、无本地观测写入，业务请求照常执行 |
| 否 | 开启 | 仅有现有 Studio 导出器 |
| 是 | 关闭 | SDK 可建立 Mastra Bridge，两个框架均能上报。不得重新开启本地观测存储 |
| 是 | 开启 | 在已有 Observability 上接入 Bridge，保留 Studio 导出器、屏蔽策略、容量管理和停机清理。一次业务调用仍只执行一次 |

云端不依赖本地观测库健康状态。既有业务数据库依赖不变。不能通过替换 `createBackendObservability`、关闭 Studio 或手工注册第二个 ARMS 导出器解决重复问题。

## 计数与关联

- 以服务端 Span 为入口。对真实存在的同步父子调用，核对 Trace ID 和父 Span ID 到根的路径。跨请求的异步工作流按运行与步骤边界核对，不能强造跨进程父链。保留 `X-Request-Id` 和原有业务关联。业务计时 Span 不必成为所有 AI Span 的父节点。
- 调用次数按模型层统计，优先使用 SDK 的 `gen_ai.client.calls.count`、`gen_ai.client.calls.error_count`、`gen_ai.client.operation.duration` 和 `gen_ai.client.token.usage`，核对导出后的实际名称、单位、`gen_ai.span.kind`、框架及模型维度。区分输入和输出，直方图看区间内的 sum。对累计序列取增量。Agent、步骤、工具、工作流可单独统计，不能把它们的汇总 Token 加入模型总数。
- 单次无重试、无工具、用量为 11/7 的固定响应，应有一次模型调用，输入 11、输出 7。两条路径各调用一次的合计为 2 次、22/14。工具驱动的两轮真实推理应保留两次。重试按 SDK 可见的模型操作与底层网络尝试分别核对。供应商未返回用量时不推算。模型首 Token 耗时与 `flp.chat.first_text` 各自保留。
- 同一推理若由两个框架分别上报模型级记录，先通过单插件对照确认来源，再用 SDK 的公开选项消除重叠，复测直接调用、Mastra 调用和真实多轮。禁止按时间、模型名或文本猜测去重。若无法同时满足覆盖与计数，保留失败证据，列明缺口后再决定替代方案，不能宣告双插件验收通过。
- 保持 parent-based 采样。100% 用于校验完整链路，0% 和未采样父级用于核对不强制留链。记录各插件在未采样时是否仍导出指标，不能用采样 Span 数替代总用量或账单。

## 正文与凭据

保持 `content.genai.enabled=false`，同时设置 `mastra.contentCapture.mode='none'`、`vercel_ai.captureContent='NO_CONTENT'` 和 `vercel_ai.emitEvents=false`。只允许排障所需的模型、框架、操作、耗时、用量与错误分类等元数据。供应商字段按适配器实际值解释，例如 `openai-compatible`，不从用户网关地址推断供应商。

对输入、模型回复、系统指令、工具参数与结果、凭据、异常内容分别植入合成标记，检查 Span 名称、属性、事件、链接、状态、指标标签、调试日志和解压后的云端载荷。检查可配置模型名、供应商错误、嵌套网址等非正文字段。现有 `networkErrors` 对 CLIENT / SERVER Span 的处理需要验证，不能把 AI 异常统归网络错误。先使用 SDK 能力，确有遗漏再在现有适配层做最小清理。高基数请求标识和原始错误不得作为指标标签。本地 Studio 继续按其独立规则保留业务上下文。

## 验收与回滚

- 用独立子进程、回环模型服务和回环接收端验证源码及构建产物。覆盖两条路径、真实流式结束和取消、工具、工作流、失败、并发隔离、采样、故障降级、双开关组合。比较开关前后的业务响应、网络次数及流式行为。
- 验收同时检查 SDK 产生的 Span、实际导出的指标值和脱敏结果。现有 HTTP、日志关联、Runtime 与业务回归全部通过。记录同负载下的冷启动、首段延迟、进程内存、指标序列数和上报量变化。
- 云端验收在已有授权测试应用中使用合成数据，按地域、工作空间、应用、版本和时间窗核对调用链及指标。没有云端证据时明确标注未验证。出口 HTTP 200 仅能证明收到响应。
- 需要紧急停用时设置 `BACKEND_APM_ENABLED=false` 并重启，影响整个后端 APM。若只需撤回 AI 采集，部署接入前版本并重启，保留 HTTP、运行时、日志关联及原有业务指标。本地观测开关无需调整。
