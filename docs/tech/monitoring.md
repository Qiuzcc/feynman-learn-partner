# 监控系统的实现与配置

## 监控范围

如果只想在本地查看一次对话或工作流的执行过程，可以直接使用 [Mastra 观测库](#使用-mastra-观测库)。如果要排查线上页面异常、请求延迟或业务失败，可以按需接入阿里云监控。两者独立开关，也可以同时使用。

| 想了解的问题                               | 使用的能力              | 数据去向                 |
| ------------------------------------------ | ----------------------- | ------------------------ |
| 页面加载慢、前端报错，哪些请求受影响？     | Web 真实用户监控（RUM） | 阿里云 Web RUM 应用      |
| 桌面端异常发生在主进程还是渲染进程？       | Electron RUM            | 阿里云 Electron RUM 应用 |
| 对话、文档生成或复述在哪个环节变慢或失败？ | 后端应用性能监控（APM） | 阿里云 Node.js 应用      |
| 哪个模型调用慢、出错或消耗较多 Token？     | 后端 AI 自动插桩        | 阿里云 Node.js 应用      |
| Agent 和工作流在一次调用中执行了哪些步骤？ | Mastra 观测             | PostgreSQL 观测库        |

## 实现原理

### 数据流与模块边界

以一次 AI 对话为例，客户端向 Node.js 后端发送业务请求，同时向各自的 RUM 应用上报诊断事件。后端向 APM 上报请求链路和业务指标，Mastra 通过独立的导出器将运行记录写入观测库。下图展示各项监控均已启用时的数据流，实线表示业务调用，虚线表示监控数据流。

```mermaid
flowchart TB
    Web["浏览器"] -->|HTTP| API["Hono API 与业务服务"]
    Desktop["Electron 渲染进程"] -->|HTTP| API
    API --> Runtime["Mastra 智能体与工作流"]
    Web -.-> WebRUM["Web RUM"]
    Desktop -.->|IPC| Main["Electron 主进程"]
    Main -.-> DesktopRUM["Electron RUM"]
    API -.-> APM["后端 APM"]
    Runtime -.-> DB[("PostgreSQL 观测库")]
```

可选监控通过接口和适配器接入。前端组件调用 [ClientTelemetry](../../apps/web/src/lib/telemetry.ts) 报告错误，后端业务代码通过 [Telemetry](../../apps/agent/src/observability/telemetry.ts) 记录操作。启动入口决定是否加载 SDK。未启用时，空实现会跳过记录并继续处理业务请求。Mastra 观测由独立的存储配置控制。

[开发启动脚本](../../scripts/telemetry-env.mjs)按进程筛选环境变量。Web 和桌面端各自只接收对应的 RUM 地址，APM 凭据只传给后端。Docker 部署通过 [Compose](../../compose.yaml) 把 Web 和后端配置分配给不同容器。

### 客户端如何采集和过滤事件

Web 和 Electron 共用 React 界面与[事件过滤规则](../../apps/web/src/lib/rum-policy.ts)，分别读取各自的监控配置。总开关和对应客户端开关均已开启时，配置通过校验后自动启动 RUM。

| 环节     | Web                                                                                                                                                                            | Electron                                                                                                                                                                          |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 读取配置 | 开发时由 [Vite](../../apps/web/vite.config.ts) 提供 `/rum-config.json`，容器启动时由[启动脚本](../../docker/selfhost/start-web.sh)生成。客户端核对上报地址、采样率和构建版本。 | [构建脚本](../../apps/desktop/scripts/build-main.mjs)把配置写入主进程产物。启动时检查部署模式和后端地址，渲染进程通过预加载桥接读取配置。                                         |
| 启动采集 | [Web 运行时](../../apps/web/src/app/telemetry/runtime.ts)在页面加载时自动初始化浏览器 SDK。                                                                                    | [主进程](../../apps/desktop/electron/main.ts)在应用启动时初始化 Electron SDK。渲染进程仅在主进程就绪后启动采集。                                                                  |
| 发送事件 | [浏览器适配器](../../apps/web/src/app/telemetry/browser.ts)采集页面性能、允许的 API 请求和应用主动报告的错误。                                                                 | [渲染进程](../../apps/web/src/app/telemetry/electron.ts)通过 IPC 传递事件。[主进程适配器](../../apps/desktop/electron/telemetry.ts)校验来源和事件内容，再通过 Electron SDK 上报。 |

上报前，客户端只保留允许的事件类型和字段。例如，聊天页地址归一为 `/chat/:id`，请求采集只匹配指定后端和允许的路径。[异常采集](../../apps/web/src/app/telemetry/errors.ts)使用阶段、固定错误码和最多五个符合规则的资源栈帧，避免发送原始异常文本。客户端不启用会话回放。

### 后端如何关联请求与业务结果

[后端启动入口](../../apps/agent/src/observability/bootstrap.ts)校验 APM 配置，按需初始化 [Node.js SDK 适配器](../../apps/agent/src/observability/arms.ts)。后端 APM 由服务端配置独立控制。配置无效或初始化失败时，后端记录警告并使用空实现。

| 负责方         | 采集范围                                   | 统计口径                                               |
| -------------- | ------------------------------------------ | ------------------------------------------------------ |
| HTTP 插桩      | Node HTTP/HTTPS 入站和出站                 | 请求量、耗时、状态、慢调用、错误和采样链路             |
| Undici 插桩    | Fetch 发起的大模型和搜索等调用             | 每次实际网络请求单独统计，包括重试和重定向             |
| Mastra 插桩    | 聊天 Agent、工具与知识文档工作流           | Agent、步骤、推理和实际工具调用的链路与指标            |
| Vercel AI 插桩 | 推荐问题、复述评估等直接使用 AI SDK 的操作 | 模型调用、耗时、错误及供应商返回的 Token 用量          |
| Runtime 插桩   | Node.js 进程                               | CPU、内存、V8 堆、GC、事件循环延迟和利用率             |
| 日志插桩       | console、Pino、Winston、Bunyan             | 存在活动 Span 时向日志注入链路关联字段                 |
| 业务代码       | 聊天、文档、复述、语音识别、游客服务       | 按操作统计结果、阶段和耗时，一次聊天可对应多次网络请求 |

后端 APM 启动后，SDK 会给活动 Span 内的 `console.log`、`console.info`、`console.warn` 和 `console.error` 输出加上 `[trace_id=… span_id=…]` 前缀。没有活动 Span 时，输出保持原样。链路关联独立于 `TELEMETRY_DEBUG`，不会额外生成请求日志，也不会将日志正文上传到阿里云日志服务（SLS）。

SDK 1.0.13 保留默认慢调用阈值 **500 ms**，正常的长流式回复也可能计入慢调用。按接口查看分布，避免流式接口影响其他接口的判断。HTTP 状态码默认按服务端 ≥ 500、客户端 ≥ 400 计错。连接错误还可能没有状态码。

[网络采集策略](../../apps/agent/src/observability/http-policy.ts)跳过健康检查、预检、协议升级、自身上报和已知凭据路径。常用动态路径在指标中归并，例如 `/conversations/:id/messages`。Trace 可保留普通业务 ID 和主机信息。应用去除 URL 查询值，清理网络异常文本，不额外捕获鉴权头、正文、音频或转写。新增含签名或令牌的路径须同步检查过滤规则。数据库自动插桩保持关闭。

模型请求保留目标主机和 `/chat/completions` 或 `/v1/chat/completions`，隐藏自定义网关前缀。带 Authorization 的 Fetch POST 若无法匹配已知模型或搜索接口，路径统一记为 `/:custom`，仍统计请求耗时、状态和错误。网络指标在聚合前去掉上游 EagleEye 请求头衍生的 `prpc`、`ppid` 标签，避免泄露查询值或按任意上游标识拆分指标。原生 HTTP/HTTPS 客户端 Span 记录收到的数值状态码。WebSocket 握手不注入 HTTP 追踪头，实时识别结果查看 `speech.recognize`。

#### 一次聊天请求的生命周期

```mermaid
sequenceDiagram
    participant C as 客户端
    participant H as 后端 HTTP 插桩
    participant A as 聊天服务
    participant M as 模型或搜索
    C->>H: POST，可带 traceparent
    H->>A: 在服务端 Span 上下文中处理请求
    A->>M: 发起 Fetch，自动创建客户端 Span
    M-->>A: 流式返回
    A-->>C: 发送响应头和文本流
    Note over A: 首段非空文本与最终业务结果分别记录
    Note over H: 响应结束或连接关闭时结算 HTTP 耗时
```

1. SDK 提取有效的 W3C 父链路，缺失或无效时按根采样率决定是否记录。下游追踪头由 SDK 注入。[Hono 中间件](../../apps/agent/src/api/http-telemetry.ts)清除入站 baggage，避免转发给外部供应商。
2. 对原有请求编号范围内的接口，中间件生成独立的 `X-Request-Id`，关联服务端与业务 Span 的 `flp.request_id`。[聊天客户端](../../apps/web/src/features/chat/runtime/chat-transport.ts)读取响应头。未采样时仍有请求编号和统计指标。其他普通 HTTP 接口也可被自动采集。
3. [聊天路由](../../apps/agent/src/api/routes/chat.ts)记录 `chat.stream`。首段耗时截至首次非空 `text-delta`，不包含浏览器渲染。流结束、取消或出错后结算业务结果。

例如，用户收到一半回复后界面提示失败，HTTP 状态码可能仍是 `200`。此时应检查 `chat.stream` 的结果和失败阶段，区分流传输异常、记忆写入失败和用户主动停止。

#### 如何核对模型调用与 Token

后端 APM 配置有效时，[适配器](../../apps/agent/src/observability/arms.ts)在导入业务模块前[注册 ESM 钩子](../../apps/agent/src/observability/ai-hooks.ts)，同时启用 `mastra` 和 `vercel_ai`。无需新增配置。Mastra 本地观测开启时，探针与 Studio 导出器共用观测实例。关闭本地写库后，两条云端采集路径仍可用。

在调用链分析中找到请求，按 Trace ID 查看关联的模型和工具步骤。工作流挂起和恢复可跨请求。生成大纲和正文时，临时 Agent 继承所在步骤的追踪上下文。一次业务操作可能包含多轮推理，每一轮也可能有多次 HTTP 尝试。排查用户等了多久可看 `flp.chat.first_text`，它还包含模型调用前的业务处理。

在指标探索中先按应用和时间窗筛选，再限定模型层 `spanKind=LLM`，按 `modelName` 和 `meterName` 分组。后者在本地导出为 `mastra` 或 `vercel_ai`。下表是 SDK 1.0.13 在本地回环接收端的实测名称，云端以工作空间的实际映射为准。

| 检查项 | SDK 指标                           | 接收端名称与单位                                                                |
| ------ | ---------------------------------- | ------------------------------------------------------------------------------- |
| 调用   | `gen_ai.client.calls.count`        | `genai_calls_count`，次                                                         |
| 错误   | `gen_ai.client.calls.error_count`  | `genai_calls_error_count`，次                                                   |
| 耗时   | `gen_ai.client.operation.duration` | `genai_calls_duration_seconds`，秒，区间总耗时除以调用次数得到平均值            |
| 用量   | `gen_ai.client.token.usage`        | `genai_llm_usage_tokens`，按 `usageType=input` 和 `output` 分别统计直方图的 sum |

同一轮推理的用量也可能出现在 Agent 和步骤的汇总属性中。只统计模型层的输入和输出，避免重复累加。不要将缺失的流式用量视为零，也不要用采样 Span 数推算费用。上报的供应商名可能是兼容适配器名称。模型和供应商标识不符合过滤规则时归入 `unknown`。

云端关闭提示词、系统指令、回复和工具输入输出的正文采集。[AI 过滤规则](../../apps/agent/src/observability/ai-policy.ts)还会清理异常消息、堆栈和模型标识中的可疑凭据。不要用密钥或用户内容作为模型、服务或工具名称。本地 Studio 按独立策略保存上下文。

#### 业务操作与指标

[操作记录器](../../apps/agent/src/observability/operation.ts)通过 `beginOperation` 开始计时，`mark` 标记阶段，`finish` 只结算一次。操作可以跨越单次 HTTP 请求。例如，[文档生成](../../apps/agent/src/observability/document-operation.ts)按任务 ID 和执行代次跟踪生成与保存，复述则分别记录音频流 `retelling.stream` 和报告评估 `retelling.assess`。

实时识别通过 WebSocket 传输。每次实际调用语音供应商时额外记录一次 `speech.recognize`，通过 `flp.operation_id` 与复述关联。仅识别操作带有 `provider` 指标标签和 `flp.provider` 属性，取值为 `bailian` 或 `volcengine`。从打开连接前计时到供应商返回 `done` 或错误，包含录音时间。停机和身份变化计取消，意外断开计中断。识别成功后保存失败只影响复述结果。统计复述次数时只选 `retelling.stream`，避免重复计数。

操作结果分为成功（`succeeded`）、失败（`failed`）、取消（`cancelled`）、中断（`interrupted`）和拒绝（`rejected`）。[指标适配器](../../apps/agent/src/observability/signals.ts)分别记录计数、耗时和业务 Span。详细链路的采样率不决定业务计数。

| 指标                     | 含义                               | 排查时关注                                     |
| ------------------------ | ---------------------------------- | ---------------------------------------------- |
| `flp.operation.total`    | 已结算的操作次数                   | 按操作、结果和身份类型区分失败、取消与拒绝     |
| `flp.operation.duration` | 业务操作耗时，单位为毫秒           | 同类操作在不同结果下的耗时分布                 |
| `flp.chat.first_text`    | 首段非空回复耗时，单位为毫秒       | 只统计产生首段文本的操作，结合失败次数判断     |
| `flp.failure.total`      | 结果为 `failed` 的操作次数         | 按操作、阶段和错误码定位故障                   |
| `flp.public.issue`       | 游客使用公共服务时遇到的问题       | 按服务、错误码和额度范围排查                   |
| `flp.telemetry.dropped`  | 业务指标写入适配器时捕获的异常次数 | 排查采集组件自身异常，不能据此推算全部丢失事件 |

### Mastra 如何保存运行记录

[Mastra 初始化模块](../../apps/agent/src/runtime/mastra.ts)通过两个独立的 PostgreSQL 连接池访问业务库和观测库。启用观测时，先初始化业务存储，再单独初始化观测存储。[导出器](../../apps/agent/src/observability/exporter.ts)在写入链路、指标和日志前过滤密钥、工作记忆、转写等敏感字段。观测记录仍可能包含业务内容，应限制访问范围。

- **故障隔离。** [观测库生命周期管理](../../apps/agent/src/observability/lifecycle.ts)默认给首次初始化预留 2 秒。若超时或写入失败，后端跳过未就绪期间的观测写入，后台按退避策略重试连接。恢复后继续采集新事件，期间跳过的事件不会补写。
- **容量控制。** [清理任务](../../apps/agent/src/observability/capacity.ts)默认每 5 分钟检查一次观测分区大小。超过 10 GiB 时，优先删除已关闭且未受保护的旧分区，目标为 8 GiB。如果没有可安全清理的分区，任务停止并告警，因此阈值不是磁盘占用的硬上限。
