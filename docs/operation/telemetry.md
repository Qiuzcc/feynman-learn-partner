# 遥测配置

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

## 语音复述

[语音追踪验收](./retelling-tracing.md) 记录服务端录音与语音识别的父子关系、质量分类、看板口径和安装版复测步骤。沿用后端 APM 开关和根采样率，操作号仅用于明细。不要开启音频、转写正文或供应商原始错误采集。
