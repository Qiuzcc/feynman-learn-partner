# 监控系统的实现与配置

[监控范围](#监控范围) · [实现原理](#实现原理) · [配置与启停](#配置与启停) · [验证与排查](#验证与排查)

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

## 配置与启停

### 选择配置文件

在对应文件中修改已有配置项。不同部署方式的模板和默认值如下。

| 运行方式         | 实际配置文件                            | 配置模板                                         | 云监控 | Mastra 观测 |
| ---------------- | --------------------------------------- | ------------------------------------------------ | ------ | ----------- |
| 本地运行源码     | 项目根目录 `.env`                       | [开发模板](../../.env.example)                   | 关闭   | 开启        |
| 本地 Docker 部署 | 项目根目录 `.env.selfhost`              | [自托管模板](../../docker/selfhost/.env.example) | 关闭   | 关闭        |
| 云端部署         | ECS 上的 `/opt/feynman/.env.production` | [生产模板](../../docker/production/.env.example) | 关闭   | 关闭        |

源码启动和 Docker 部署脚本会自动指定运行环境，无需在上述文件中填写 `DEPLOYMENT_MODE`。桌面端安装包单独配置，见[桌面端打包](#桌面端打包)。

### 使用 Mastra 观测库

在选定的环境文件中设置以下开关，然后[应用配置](#应用配置)。仅使用 Mastra 时可以保持 `TELEMETRY_ENABLED=false`。

```dotenv
BACKEND_OBSERVABILITY_ENABLED=true
```

即使关闭采集，后端仍需要观测库连接。源码环境使用 `OBSERVABILITY_DATABASE_URL`，Docker 自托管由 Compose 生成连接地址，云端使用 `RDS_OBS_URL`。

源码运行时，可在 `.env` 中调整观测库的容量检查策略。下面是默认值，分别表示容量阈值（GiB）、清理目标占阈值的比例和检查间隔（毫秒）。现有 Compose 文件没有向后端传递这三项，容器使用默认值。

```dotenv
OBSERVABILITY_MAX_SIZE_GB=10
OBSERVABILITY_CLEANUP_TARGET_RATIO=0.8
OBSERVABILITY_CLEANUP_INTERVAL_MS=300000
```

### 接入阿里云监控

只为需要监控的端准备接入信息。Web 和 Electron 各使用自己的 RUM 上报地址，后端使用 Node.js APM 接入参数。需要关联前后端链路时，建议使用同一地域、同一工作空间下的不同应用。

在对应环境文件中将总开关设为 `true`，然后按下文启用所需的端。**仅开启总开关不会启动任何一端的云监控。** 例如，只排查后端问题时，填写后端 APM 配置即可，两个 RUM 开关保持关闭。

```dotenv
TELEMETRY_ENABLED=true
```

#### Web 和桌面端 RUM

以下示例中的地址是格式占位符。请替换为各自应用的完整 HTTPS 上报地址，保留 `workspace` 和 `service_id` 两个查询参数及其顺序。客户端可以读取这些地址，请勿在其中放入后端密钥。

```dotenv
# Web
RUM_WEB_ENABLED=true
RUM_WEB_ENDPOINT=https://<接入点>.log.aliyuncs.com/rum/web/v2?workspace=<工作空间>&service_id=<Web应用ID>

# Electron 开发版，仅在本机 .env 中配置
RUM_ELECTRON_ENABLED=true
RUM_ELECTRON_ENDPOINT=https://<接入点>.log.aliyuncs.com/rum/web/v2?workspace=<工作空间>&service_id=<桌面应用ID>

# 客户端采样率，填百分数，不带百分号
RUM_SESSION_PERCENT=100
RUM_TRACE_PERCENT=10
```

`RUM_SESSION_PERCENT` 决定采集多少会话，取值大于 0 且不超过 100，设为 0 时客户端监控不启动。`RUM_TRACE_PERCENT` 决定对允许追踪的请求进行链路采样的比例，取值为 0 到 100，设为 0 可关闭客户端链路追踪。

**客户端自动启用采集，无需用户授权。** 启用后，阿里云可能接收错误、性能、IP 和设备信息。Web 和桌面端不再读取或写入旧版诊断偏好，即使用户曾选择关闭，也会按当前部署配置采集。要停用某一端，请[关闭对应开关并重新加载配置](#关闭监控)。

#### 后端 APM

在后端所在环境中填写以下配置。将示例应用名、地域和占位值换成实际接入参数。`ARMS_LICENSE_KEY` 仅供后端使用，请勿提交到 Git 或写入客户端配置。

```dotenv
BACKEND_APM_ENABLED=true
ARMS_APP_NAME=feynman-node
ARMS_REGION_ID=cn-hangzhou
ARMS_WORKSPACE=<工作空间>
ARMS_LICENSE_KEY=<后端接入密钥>
ARMS_NETWORK_STRATEGY=auto
APM_ROOT_TRACE_PERCENT=5
```

`ARMS_NETWORK_STRATEGY` 支持 `auto` 和 `public`。后端收到有效的上游追踪信息时沿用父链路的采样决定。独立发起的链路按 `APM_ROOT_TRACE_PERCENT` 采样，范围为 0 到 100，默认 5。将其设为 0 仍会记录业务指标。

#### 桌面端打包

桌面端在构建时固定后端和监控配置。选择打包渠道后，在同一个来源填写所有字段。无需设置 `DEPLOYMENT_MODE`。

| 渠道     | 填写位置                                             | 生效方式                                                     |
| -------- | ---------------------------------------------------- | ------------------------------------------------------------ |
| 自托管   | 根目录 `.env.selfhost`，保留唯一的 `SELFHOST_MODE=1` | macOS 运行 `pnpm package:desktop`                            |
| 官方云端 | GitHub 仓库的 Actions Variables，逐项添加同名变量    | [运行 Desktop installers](../../README.md#github-打包官方版) |

以下示例用于开启采集。请替换后端和整个接入地址。只填写公开配置，禁止上传环境文件或后端密钥。

```dotenv
VITE_BACKEND_BASE_URL=https://learn.example.org
TELEMETRY_ENABLED=true
RUM_ELECTRON_ENABLED=true
RUM_ELECTRON_ENDPOINT=https://<接入点>.log.aliyuncs.com/rum/web/v2?workspace=<工作空间>&service_id=<桌面应用ID>
RUM_SESSION_PERCENT=100
RUM_TRACE_PERCENT=10
```

两个开关默认关闭。自托管总开关和采样率也供相应的 Compose 服务使用。官方云端包始终要求非回环 HTTPS 地址，ECS 开关不影响它。自托管包关闭监控时可使用域名或默认回环地址。启用监控后，两种渠道都要求显式填写后端和桌面端点。缺项或采样率无效会阻止打包。修改后需重新构建并安装。

### 应用配置

| 运行方式         | 修改后的操作                                                                                                   |
| ---------------- | -------------------------------------------------------------------------------------------------------------- |
| 本地运行源码     | 停止并重新运行 `pnpm dev`。开发桌面端时，分别重启 `pnpm dev:backend` 和 `pnpm dev:desktop`。                   |
| 本地 Docker 部署 | 在项目根目录运行 `pnpm selfhost:up` 或 `sh docker/selfhost/compose.sh up -d --wait`，让 Compose 重新读取配置。 |
| 云端部署         | 在 ECS 上执行下方命令，使用当前版本应用配置，详见[云端部署指南](cloud-deployment.md)。                         |
| 桌面端安装包     | 重新打包并安装新版本。修改服务器的开关不会更新已分发的安装包。                                                 |

```bash
# 在 ECS 上执行
cd /opt/feynman
version=$(cat .current-release)
bash "releases/$version/release.sh" apply
```

### 关闭监控

将对应端的 `RUM_WEB_ENABLED`、`RUM_ELECTRON_ENABLED` 或 `BACKEND_APM_ENABLED` 设为 `false`，或用 `TELEMETRY_ENABLED=false` 关闭该环境的全部云监控。要停止 Mastra 观测库写入，单独设置 `BACKEND_OBSERVABILITY_ENABLED=false`。然后按[应用配置](#应用配置)重新加载设置，Web 用户需刷新已打开的页面。

如果自动插桩出现凭据泄露、重复记录、业务异常或明显资源回归，先关闭 `BACKEND_APM_ENABLED` 并重启后端。若只需撤回两种 AI 插桩，部署接入前版本（本分支为 `708e739`）并重启，再按原配置启用 APM。RUM 与 Mastra 的开关无需调整。

## 验证与排查

### 离线验证后端上报

在仓库根目录运行以下命令。测试使用虚拟凭据、本机回环接收端和模拟上游，需要支持 `req -addext` 的 OpenSSL 生成临时测试证书。

```bash
pnpm --filter agent build
node apps/agent/tests/smoke/apm-native.mjs all
```

依次看到 `runtime OK`、`logging OK`、`inbound OK`、`outbound OK` 和 `ai OK` 表示对应场景通过。可将 `all` 换成 `ai` 单独验证模型链路。直接调用和注册 Agent 各执行一次，固定响应各含输入 11、输出 7，预期合计 2 次、输入 22、输出 14。两轮工具场景另行统计。并发采样用例中 4 次直接调用只保留 2 条模型链路，实测指标仍计 4 次、输入 44、输出 28。

若见 `APM_AI_HOOK_INIT_FAILED`，检查部署产物能否解析 `@loongsuite/cms_node_sdk/import-hooks`。注册失败时 AI 插桩关闭，后端仍尝试初始化其他 APM 能力。若只有出站 HTTP 而没有模型 Span，核对是否在 SDK 启动前已导入 AI 模块，并用 100% 测试采样排除父级未采样的情况。Node 24 是部署基线，Node 26.8.1 会提示 `DEP0205`，该提示本身不代表注册失败。

升级探针时复验 ESM 加载、凭据过滤、异常元数据、网络状态码及聚合前的指标标签。完整回归 `node scripts/telemetry-smoke.mjs` 会重建产物并启动浏览器和 Electron。另用专用测试库执行 `pnpm db:test:up` 和 `pnpm --filter agent test:mastra-pg`，核对两套观测共存与观测库故障降级。仅在本次启动了测试容器时运行 `pnpm db:test:down`。

### 检查 Mastra 观测库

本地运行源码时，先启动数据库和后端，完成一次对话，再在项目根目录另开终端启动只读的观测 Studio。

```bash
pnpm studio:obs
```

打开 [Traces](http://127.0.0.1:4198/traces) 查看执行步骤，也可以查看 [Metrics](http://127.0.0.1:4198/metrics) 和 [Logs](http://127.0.0.1:4198/logs)。该命令默认读取本机 `.env`，不会自动连接自托管容器或云端数据库。

如果对话正常但看不到新链路，先核对 Studio 和后端的观测库地址，再查看后端是否输出 `Studio 观测状态 down` 或 `recovered`。健康检查 `/readyz` 只探测业务库，不能据此判断观测库是否可用。

### 在开发终端验证桌面对话

在根目录 `.env` 设置 `TELEMETRY_DEBUG=true`，分别重启 `pnpm dev:backend` 和 `pnpm dev:desktop`。调试默认关闭，仅用于源码开发的后端 APM 和 Electron RUM。它不会打开监控或改变采样率。Web 浏览器和 Mastra 观测不受影响。

在桌面端发起一次对话，等待回复结束。下面是两端终端可能出现的日志，状态码和顺序取决于接收端和 SDK 批处理时机。

```text
[RUM] SDK initialized session_sample=100% trace_sample=100%
[RUM] collected resource fetch chat.stream
[RUM] upload sending
[RUM] upload HTTP 204
```

```text
[APM] SDK initialized root_sample=100%
[trace_id=0123456789abcdef0123456789abcdef span_id=0123456789abcdef] [APM] HTTP span recording=true
[APM] metrics recorded chat.stream succeeded flp.operation.total flp.operation.duration flp.chat.first_text
[APM] span chat.stream recording=true
[APM] export traces sending
[APM] export traces HTTP 200
[APM] export metrics HTTP 200
```

- 用日志中的 `trace_id` 在阿里云调用链分析中查找已采样并成功上报的链路，再用 `span_id` 定位具体步骤。
- `HTTP span recording=true` 表示绑定请求编号时有正在记录的服务端 Span。`recording=false` 时检查父级和根采样率。父子关系在调用链详情或离线测试中核验。
- `collected` 和 `metrics recorded` 表示本地事件通过过滤或指标写入调用完成。`sending` 表示观察到上报请求。链路、指标、元数据分别发送，可能先后到达。仅看到 `metadata` 不能确认链路或指标已发送。
- `HTTP 2xx` 表示收到成功响应头，无法据此确认单条事件已入库或控制台可见。`HTTP 4xx/5xx` 表示接收端返回错误，`network_error` 表示没有收到响应头。SDK 可能合批或重试，日志相邻的采集和发送记录不一定一一对应。

监控调试日志不输出完整 URL、请求编号（`X-Request-Id`）、密钥、对话正文或原始错误。排查后设回 `TELEMETRY_DEBUG=false` 并重启两个进程。

### 检查云监控

按已启用的端选择检查项。建议使用真实的对话请求验证，健康检查 `/readyz` 不在追踪范围内。

| 现象                        | 检查方法                                                                                                                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web 监控未启动              | 访问站点的 `/rum-config.json`，例如[本地 Docker 配置](http://127.0.0.1:8080/rum-config.json)。若 `enabled` 为 `false`，核对总开关、Web 开关、地址和采样率。为 `true` 时，刷新页面并核对构建版本。 |
| 桌面端监控未启动            | 核对打包摘要中的渠道、后端地址及监控状态，再检查对应来源的开关和端点。确认已安装新版本。                                                                                                          |
| 已配置 RUM 但没有事件       | 核对会话采样率。切换页面、发起对话，再到对应的 Web 或 Electron RUM 应用查看会话和请求。                                                                                                           |
| 聊天响应缺少 `X-Request-Id` | 查看 `/chat/personalAssistant` 的响应头和后端启动日志。`APM_CONFIG_INVALID` 表示参数无效，`APM_INIT_FAILED` 表示 SDK 初始化失败。                                                                 |
| 有请求编号但查不到链路      | 核对环境、应用、时间范围和采样率。可在测试环境临时将相关采样率调至 `100`，重试后恢复原值。                                                                                                        |

#### 调用链有数据，实体详情仍为零

调用链可以展示手动创建的 Span。实体详情还需核对标准请求指标。先确认后端版本，旧版只有手动 HTTP Span 和自定义业务指标。使用授权测试应用，记录版本、地域、工作空间、应用名、实例、采样率和时间窗。用合成数据完成聊天、搜索、复述和一次受控失败，逐一核对下表。

| 视图       | 核对内容                                                                                                              |
| ---------- | --------------------------------------------------------------------------------------------------------------------- |
| 实体详情   | 请求、耗时和错误曲线是否随测试流量变化                                                                                |
| 提供服务   | 聊天等入站接口和动态路径的归并情况                                                                                    |
| 依赖服务   | 模型与搜索的下游目标、请求次数和耗时                                                                                  |
| 调用链分析 | 一条入站 Server Span 和相应的出站 Client Span，业务操作的结果和阶段                                                   |
| 指标探索   | 检索本地导出的 `arms_rpc_requests_count`、`arms_rpc_requests_seconds`、`flp.*` 及平台映射名称，核对服务端和客户端维度 |
| 实例监控   | 同一实例的 CPU、内存、堆、GC 和事件循环样本                                                                           |

若标准指标可查而图表仍空，核对图表查询的应用、实例标签与时间范围。若标准指标也查不到，分别核对指标发送状态和云端接收、映射情况。上线前用同等负载比较 CPU、内存、指标系列数和上报字节量。

### 如何排查首段回复延迟

先在 RUM 中找到用户反馈时段内的聊天请求，核对客户端版本和页面性能。再看相同时段后端的 `flp.chat.first_text` 和按 `operation=chat.stream` 筛选的 `flp.operation.duration`。如果首段耗时升高，优先检查上下文处理和模型响应。如果只有总耗时升高，继续检查后续生成与保存阶段。若两项耗时都正常，结合客户端网络和渲染情况进一步排查。

这些指标反映一组请求的分布。定位单次异常时，优先使用对应的 Trace ID 或请求编号核对记录，避免把不同请求的耗时直接相减。
