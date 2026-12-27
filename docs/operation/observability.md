# 可观测性配置指南

先选运行方式，再按需修改对应配置块。以下命令默认在项目根目录执行。想了解采集范围和数据去向，见[可观测性设计](../tech/observability-design.md)。

| 目标                     | 最少需要修改的配置                            | 验证位置                  |
| ------------------------ | --------------------------------------------- | ------------------------- |
| 本地回看 Agent 或工作流  | [Mastra 观测库](#mastra-观测库)，源码默认开启 | Mastra Studio             |
| 查看浏览器性能和请求     | [Web RUM](#web-rum)                           | 浏览器网络面板、Web 应用  |
| 查看桌面端异常           | [Electron RUM](#electron-rum)                 | 桌面开发终端、桌面应用    |
| 查看后端和模型耗时       | [后端 APM](#后端-apm)                         | 后端终端、Node.js 应用    |
| 关联一次对话的前后端请求 | 任选一个客户端 RUM，再启用后端 APM            | [联调与排查](#联调与排查) |
| 停止采集                 | [关闭观测](#关闭观测)                         | 重新加载配置后验证        |

## 选择配置文件

| 运行方式      | 修改位置                                                                                    | Mastra 默认值 | 云监控默认值 |
| ------------- | ------------------------------------------------------------------------------------------- | ------------- | ------------ |
| 源码开发      | 根目录 `.env`，见[开发模板](../../.env.example)                                             | 开            | 关           |
| Docker 自托管 | 根目录 `.env.selfhost`，见[自托管模板](../../docker/selfhost/.env.example)                  | 关            | 关           |
| 云端部署      | ECS 上的 `/opt/feynman/.env.production`，见[生产模板](../../docker/production/.env.example) | 关            | 关           |
| 桌面安装包    | [打包时配置](#桌面安装包)，后端另行配置                                                     | 由后端决定    | 关           |

首次搭建请先完成[快速开始](quick-start.md)。修改已有变量，避免同名项重复。启动脚本会指定部署模式，无需手填 `DEPLOYMENT_MODE`。

## Mastra 观测库

只想查看执行步骤时，保持云监控关闭即可。

```dotenv
BACKEND_OBSERVABILITY_ENABLED=true
```

**即使关闭采集，也要保留观测库连接。** 业务库和观测库须使用不同数据库。

| 环境   | 连接配置                                                                              |
| ------ | ------------------------------------------------------------------------------------- |
| 源码   | `pnpm env:init` 初始化 `.env`，检查 `OBSERVABILITY_DATABASE_URL` 与现有数据库凭据一致 |
| 自托管 | Compose 用 `OBSERVABILITY_DB_PASSWORD` 构造连接地址                                   |
| 云端   | 设置 `RDS_OBS_URL`，与 `RDS_APP_URL` 分开                                             |

**本地验证**　[应用配置](#应用配置)后完成一次对话，另开终端执行 `pnpm studio:obs`。打开终端打印的本地 Studio 地址（端口 `4198`），在 Traces 中按时间查找刚才的执行，展开查看步骤。Studio 从开发配置读取观测库地址，以只读连接查询。

### 容量参数

源码开发按需修改以下变量。当前自托管和生产 Compose 均未向后端传入这三项，容器使用默认值。

| 变量                                 | 默认值   | 作用                                  |
| ------------------------------------ | -------- | ------------------------------------- |
| `OBSERVABILITY_MAX_SIZE_GB`          | `10`     | 超过该容量才触发清理，单位 GiB        |
| `OBSERVABILITY_CLEANUP_TARGET_RATIO` | `0.8`    | 清理目标占阈值的比例，大于 0 且小于 1 |
| `OBSERVABILITY_CLEANUP_INTERVAL_MS`  | `300000` | 检查间隔，正整数毫秒，默认 5 分钟     |

降低阈值可能触发历史分区删除。调整前先了解[分区保护与回收规则](../tech/observability-design.md#容量管理)。

## 云监控

```mermaid
flowchart TD
    A["TELEMETRY_ENABLED=true"] --> B["Web 开关 + Web 端点"]
    A --> C["Electron 开关 + 桌面端点"]
    A --> D["APM 开关 + ARMS 接入参数"]
    B --> W["浏览器"]
    C --> E["桌面端"]
    D --> H["后端服务"]
```

每个示例都包含总开关。合并使用时在同一文件中保留一行总开关即可。把尖括号占位符替换成对应应用的实际值，勿提交真实凭据。

### Web RUM

```dotenv
TELEMETRY_ENABLED=true
RUM_WEB_ENABLED=true
RUM_WEB_ENDPOINT=<Web 应用的完整 HTTPS 上报地址>
```

[应用配置](#应用配置)后刷新浏览器，在开发者工具的网络面板检查 `/rum-config.json`。预期返回 `enabled: true` 和 Web 应用对应的版本、采样率。再切换页面或发起对话，在 Web RUM 应用中按时间和版本查找事件。

### Electron RUM

```dotenv
TELEMETRY_ENABLED=true
RUM_ELECTRON_ENABLED=true
RUM_ELECTRON_ENDPOINT=<桌面应用的完整 HTTPS 上报地址>
```

Web 和 Electron 分别复制各自的端点。格式如下，保留路径、参数名和顺序，勿追加其他参数。

```text
https://<接入域名前缀>.log.aliyuncs.com/rum/web/v2?workspace=<工作空间>&service_id=<应用ID>
```

源码开发检查 `VITE_BACKEND_BASE_URL` 指向正在运行的后端，按下表启动桌面端。桌面窗口从主进程获取配置，验证时查看[桌面终端](#联调与排查)和 Electron RUM 应用。

#### 桌面安装包

| 渠道       | 在哪里设置                                     | 如何生效                                       |
| ---------- | ---------------------------------------------- | ---------------------------------------------- |
| 本地自托管 | 根目录 `.env.selfhost`，保留 `SELFHOST_MODE=1` | 在 macOS 执行 `pnpm package:desktop`，安装新包 |
| 云端发布   | GitHub Actions Variables                       | 重新运行桌面发布工作流并安装新版本             |

两个渠道都需显式设置 `VITE_BACKEND_BASE_URL`、上面的两个开关和桌面端点，以及按需设置的采样率。云端地址须为非回环 HTTPS 地址。修改 ECS 配置不会改变已安装的客户端。

### 后端 APM

```dotenv
TELEMETRY_ENABLED=true
BACKEND_APM_ENABLED=true
ARMS_APP_NAME=feynman-node
ARMS_REGION_ID=cn-hangzhou
ARMS_WORKSPACE=<后端工作空间>
ARMS_LICENSE_KEY=<后端接入密钥>
ARMS_NETWORK_STRATEGY=auto
```

应用名和地域为示例，按实际接入信息修改。网络策略可选 `auto` 或 `public`（公网）。密钥只写入后端配置，不能放进 Web 公开配置或桌面打包变量。

[应用配置](#应用配置)后完成一次对话。在 Node.js 应用查看 `flp.operation.total` 中的 `chat.stream`，再查采样到的请求和模型调用。AI 插桩随 APM 初始化，无需额外的模型密钥用于监控。

### 采样参数速查

直接填写数字，不带百分号。两个 RUM 端使用相同的参数名，分别从各自的配置来源读取。

| 变量                     | 默认值 | 范围与作用                                                                                   |
| ------------------------ | ------ | -------------------------------------------------------------------------------------------- |
| `RUM_SESSION_PERCENT`    | `100`  | 启用时大于 0 且不超过 100。填 0 时 Web 和开发桌面端不启动 RUM，启用 RUM 的桌面打包会校验失败 |
| `RUM_TRACE_PERCENT`      | `10`   | 0–100，允许追踪的客户端请求采样率。0 关闭客户端链路追踪                                      |
| `APM_ROOT_TRACE_PERCENT` | `5`    | 0–100，仅影响后端新建的根链路。有效上游采样决定优先                                          |

## 应用配置

| 场景             | 操作                                                                                                                 |
| ---------------- | -------------------------------------------------------------------------------------------------------------------- |
| 源码 Web 与后端  | 停止原开发进程，再运行 `pnpm dev`                                                                                    |
| 源码桌面端与后端 | 两个终端分别运行 `pnpm dev:backend` 和 `pnpm dev:desktop`。已有后端时只需重启配置变更的进程                          |
| 自托管           | 执行 `pnpm selfhost:up` 让 Compose 重新读取环境变量，随后用 `pnpm selfhost:ps` 检查状态。单纯 restart 不更新容器环境 |
| 云端现有版本     | 在 ECS 确认 `.env.production` 权限为 `0600`，进入当前运行版本的目录执行下方命令                                      |
| 桌面安装包       | 按[打包渠道](#桌面安装包)重新发布                                                                                    |

云端只更新配置时，在当前版本目录 `/opt/feynman/releases/<当前版本>` 执行。不要选择其他版本目录，以免切换运行镜像。

```bash
bash release.sh apply both
```

[发布脚本](../../docker/production/release.sh)会用现有镜像更新 agent 和 web，等待服务就绪。变更后重新加载 Web 页面。

## 联调与排查

在源码开发的 `.env` 临时加入下列配置，先确保目标端的开关、端点和接入信息已经填写。

```dotenv
TELEMETRY_DEBUG=true
RUM_SESSION_PERCENT=100
RUM_TRACE_PERCENT=100
APM_ROOT_TRACE_PERCENT=100
```

1. 重启对应进程，发送一条能产生文本回复的对话，记下时间。
2. 按下表检查各阶段。调试开关只输出脱敏状态，不会自动启用 SDK 或改变采样率。
3. 验证后恢复原采样率并关闭调试，重新启动。

| 观察位置          | 预期信号                                                | 能确认什么                                |
| ----------------- | ------------------------------------------------------- | ----------------------------------------- |
| Electron 开发终端 | `[RUM] upload sending`、`upload HTTP 2xx`               | 桌面端发起上报并收到成功响应              |
| 后端开发终端      | `[APM] SDK initialized`、`metrics recorded chat.stream` | SDK 启动、业务指标已在进程内记录          |
| 后端开发终端      | `[APM] export … HTTP 2xx`                               | 上报请求收到成功响应                      |
| 云端应用          | 对应时间段、应用和版本的事件或链路                      | 数据已可查询。HTTP 成功本身无法确认这一点 |

### 常见问题

| 现象                          | 先检查                                                                                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Studio 没有新记录             | 核对后端与 Studio 的观测库地址、采集开关。查看后端有无 `Studio 观测状态 down`，恢复后重新触发一次执行                                      |
| Web 配置返回 `enabled: false` | 检查总开关、Web 开关、端点参数顺序和会话采样率。容器需重新应用配置                                                                         |
| 后端报 `APM_CONFIG_INVALID`   | 检查四项 ARMS 接入值、地域格式、网络策略、采样率和部署模式冲突                                                                             |
| 后端报 `APM_INIT_FAILED`      | SDK 初始化失败，业务可继续运行。检查后端构建产物和运行环境，重启后确认初始化日志                                                           |
| 有指标，没有 Trace            | 检查客户端请求采样和后端根采样。上游明确不采样时，只调高后端比例无法补采                                                                   |
| 有后端 Trace，缺少前端关联    | 用无查询串的 `POST /chat/personalAssistant` 验证，检查请求是否携带 `traceparent`。详见[请求关联](../tech/observability-design.md#请求关联) |

## 关闭观测

只关闭一个云端应用时，将对应的 `RUM_WEB_ENABLED`、`RUM_ELECTRON_ENABLED` 或 `BACKEND_APM_ENABLED` 设为 `false`。要同时停止云端上报和 Mastra 采集，在各自配置来源中设置以下开关，再[应用配置](#应用配置)。

```dotenv
TELEMETRY_ENABLED=false
BACKEND_OBSERVABILITY_ENABLED=false
```

保留数据库连接。关闭采集不会删除历史数据。已发布的桌面端需要单独更新安装包。
