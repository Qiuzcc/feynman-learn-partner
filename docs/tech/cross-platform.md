# 一码双端：Web 与 Electron 的跨端实现

浏览器和桌面应用都从 [apps/web/src/main.tsx](../../apps/web/src/main.tsx) 启动 React。两端共享聊天、知识库、复述和设置的实现。Electron 提供桌面窗口、本地资源加载和系统权限接口，业务请求仍由前端发往独立部署的 Agent 服务。

| 想了解的问题                         | 从这里开始                                               |
| ------------------------------------ | -------------------------------------------------------- |
| 哪些代码两端共用？                   | [总体架构](#总体架构)                                    |
| 为什么将页面资源打包进 Electron？    | [设计决策](#设计决策)                                    |
| 安装包里的页面怎样访问服务器？       | [双端运行机制](#双端运行机制)                            |
| 桌面端如何处理窗口、登录状态和监控？ | [平台差异与适配](#平台差异与适配)                        |
| 点击录音后，哪些步骤经过主进程？     | [麦克风授权与音频采集](#麦克风授权与音频采集)            |
| 新功能该写在哪里，怎样验证？         | [构建与交付](#构建与交付)、[跨端开发原则](#跨端开发原则) |

## 总体架构

实线表示运行时调用，虚线表示源码的构建目标。图中两端都使用项目提供的 Compose 服务入口。

```mermaid
flowchart TB
    S["apps/web · 共享前端源码"]
    subgraph Desktop["Electron 桌面应用"]
        R["渲染进程中的 React 应用"]
        L["安装包内的静态资源"]
        P["Preload 暴露的接口"]
        M["主进程"]
        R -->|页面资源| L
        R -->|调用原生能力| P
        P <-->|IPC| M
    end
    subgraph Web["Web 浏览器"]
        W["React 应用"]
    end
    subgraph Server["服务端"]
        C["Caddy"]
        C -->|静态文件| F["Web 静态资源"]
        C -->|反向代理| A["Agent 后端 · agent:4111"]
    end
    S -. 桌面构建 .-> L
    S -. Web 构建 .-> F
    W -->|页面资源与业务请求| C
    R -->|业务请求| C
    M -->|窗口与权限| OS["操作系统"]
```

**一次对话走哪条路径？** 两端共用聊天接口 `/chat/personalAssistant`。浏览器和桌面渲染进程都向 Caddy 发送请求，由它反向代理到 `agent:4111`。桌面端从安装包读取页面资源，发送聊天请求时无需 Electron 主进程通过 IPC 转发。

### 代码复用边界

| 职责                 | 实现位置                                                                                 | 如何复用                                        |
| -------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------- |
| 页面、路由、业务状态 | [Web 应用](../../apps/web/src/app)、[业务功能](../../apps/web/src/features)              | 两端挂载相同的 React 组件和业务运行时           |
| HTTP 请求与接口类型  | [请求封装](../../apps/web/src/lib/http/request.ts)、[接口契约](../../packages/contracts) | 共用请求逻辑与类型，服务地址在入口解析          |
| 窗口、导航、系统权限 | [Electron 主进程](../../apps/desktop/electron/main.ts)                                   | 集中处理桌面容器与操作系统交互                  |
| 页面可调用的原生能力 | [Preload](../../apps/desktop/electron/preload.ts)                                        | 用 `contextBridge` 暴露具体方法，页面按能力调用 |
| 地址校验             | [service-origin.mjs](../../apps/web/src/lib/service-origin.mjs)                          | Vite、桌面打包脚本与运行时代码共用规则          |

页面内部的组件划分、状态和数据流见 [Web 前端架构](web-architecture.md)。

## 设计决策

**两端共享前端源码，分别构建、独立发布。** Web 将静态资源部署到服务器，桌面端将它们与主进程、Preload 一起[打包交付](#构建与交付)，通过 `app://` 加载页面。

| 考量           | 随安装包加载（当前方案）                   | 从远程站点加载                               |
| -------------- | ------------------------------------------ | -------------------------------------------- |
| 启动与离线体验 | 本地读取界面资源，断网时仍可加载应用外壳   | 首次加载依赖网络，离线使用需另行设计缓存     |
| 原生接口兼容   | 渲染进程、Preload 和主进程一起测试、发布   | 新页面需兼容旧客户端提供的原生接口           |
| 页面代码来源   | 安装包版本决定窗口加载的代码               | 站点发布可直接改变桌面窗口加载的代码         |
| 界面更新       | 用户更新客户端后生效，安装包需包含静态资源 | 部署后重新加载即可获取新版页面，安装包可更小 |
| 后端兼容       | 多个客户端版本可能长期共用同一后端         | 页面与后端更容易协调发布                     |

项目优先保障桌面启动体验和原生接口的版本一致性。以[麦克风授权](#麦克风授权与音频采集)为例，页面与授权接口随包更新，单独发布网站不会让旧客户端突然调用新版接口。

代价是桌面端的界面修复也要随客户端分发。后端更新 API 或流式响应格式时，仍需考虑尚未升级的客户端。

## 双端运行机制

### 从启动到同一个 React 入口

```mermaid
flowchart TD
    W["浏览器访问站点"] --> H["从 Web 服务器加载页面"]
    D["启动 Electron"] --> S["注册 app 协议，等待应用就绪"]
    S --> P["按后端地址选择 Session，安装协议与权限处理器"]
    P --> B["创建 BrowserWindow，绑定 Session 和 Preload"]
    B --> Q{"是否指定开发页面地址？"}
    Q -->|是| V["加载 Vite 开发页面"]
    Q -->|否| L["通过 app 协议加载安装包页面"]
    H --> R["main.tsx 渲染 React 应用"]
    V --> R
    L --> R
    R --> A["共享路由、身份校验和工作区"]
```

桌面端用 `DESKTOP_RENDERER_URL` 选择窗口加载地址。它和业务后端地址用途不同。开发时可以从本机 Vite 加载页面，同时访问另一个端口上的 Agent。

### 页面从哪里加载

| 场景       | 页面入口示例                    | 静态资源来源             |
| ---------- | ------------------------------- | ------------------------ |
| Web 部署   | `https://learn.example.org/`    | Web 服务器               |
| 桌面开发   | `http://localhost:3000/`        | 以桌面模式启动的 Vite    |
| 桌面安装包 | `app://mastra-shell/index.html` | 安装包的 `resources/web` |

[自定义协议处理器](../../apps/desktop/electron/app-protocol.ts)将 URL 路径解码并解析到资源目录。无扩展名的路径回到 `index.html`，有扩展名的文件按类型返回 MIME。无效编码、解析后越出资源目录或读取失败时返回 404。

两端共用 [TanStack Router 的 Hash 历史](../../apps/web/src/app/router.tsx)。例如，访问同一条历史对话时，页面地址不同，路由读取的片段相同。

```text
Web       https://learn.example.org/       #/chat/123
桌面端    app://mastra-shell/index.html    #/chat/123
          └─ 容器负责加载页面              └─ React 路由选择会话
```

### 请求发往哪里

**业务请求是否经过 Caddy，取决于服务地址。** [前端配置](../../apps/web/src/lib/config.ts)将 `VITE_BACKEND_BASE_URL` 解析为 `MASTRA_URL`。Web 未指定地址时使用当前站点的 `window.location.origin`，桌面端则需要明确的服务地址。

| 运行场景                                                                                         | 服务地址示例                | 双端业务请求路径       |
| ------------------------------------------------------------------------------------------------ | --------------------------- | ---------------------- |
| [源码开发](../../.env.example)默认配置                                                           | `http://127.0.0.1:4111`     | 客户端 → Agent         |
| [Docker 自托管](../../compose.yaml)默认配置                                                      | `http://127.0.0.1:8080`     | 客户端 → Caddy → Agent |
| 自托管或[生产部署](../../compose.production.yaml)使用[项目 HTTPS 入口](../../compose.https.yaml) | `https://learn.example.org` | 客户端 → Caddy → Agent |

[桌面自托管打包脚本](../../apps/desktop/scripts/package-origin.mjs)优先使用显式配置的地址，否则按部署方式选择自托管域名或本机 8080 端口。[Caddy 路由](../../docker/selfhost/Caddyfile)将匹配的业务请求转发给容器内的 `agent:4111`，Compose 未将该端口发布到宿主机。

显式配置只接受 HTTPS 或回环 HTTP 的源地址，不带业务路径、查询串或片段。桌面安装包的 `app://mastra-shell` 只负责页面资源。后端需在 `BACKEND_ORIGINS` 中允许实际页面来源，参见[开发模板](../../.env.example)和[后端来源校验](../../apps/agent/src/config/env.ts)。

> 安装包可以从本地读取界面资源。登录、同步历史和发起对话仍需连接后端。若安装包指向 `127.0.0.1`，它访问的是安装该应用的电脑。

## 平台差异与适配

### 何时判断平台，何时检查能力

| 判断方式                              | 项目示例                               | 适用场景                   |
| ------------------------------------- | -------------------------------------- | -------------------------- |
| 构建标识 `IS_DESKTOP`                 | 选择会话恢复策略、窗口布局、RUM 适配器 | 目标运行容器在构建时已确定 |
| 运行时检查 `window.desktopMicrophone` | 录音前是否多走一步系统授权             | 只有部分桌面平台提供该接口 |

同一份桌面渲染代码可以运行在 macOS 和 Windows。仅凭 `IS_DESKTOP` 无法判断麦克风桥接接口是否存在。

### 窗口与布局

[主进程](../../apps/desktop/electron/main.ts)使用 `hiddenInset` 标题栏。macOS 窗口按钮会占用页面左上角，侧边栏折叠后，页头需要接手这块留白。

```text
侧边栏展开                         侧边栏折叠
┌────────────┬──────────────┐     ┌───────────────────────────┐
│ ● ● ●      │ 页头工具      │     │ ● ● ●    页头工具         │
│ 侧边栏     │ 业务内容      │     │ 业务内容                  │
└────────────┴──────────────┘     └───────────────────────────┘
```

| 事件                          | 处理方式                                                                                                                                                            |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 页面 DOM 就绪、进入或退出全屏 | 主进程发送 `window-fullscreen`，Preload 同步根元素的 `data-desktop-fullscreen` 属性                                                                                 |
| 侧边栏折叠或全屏状态改变      | [布局 Hook](../../apps/web/src/components/workspace/use-desktop-traffic-light-inset.ts)仅在桌面窗口非全屏且侧边栏折叠时要求页头避让                                 |
| 拖动窗口或点击按钮            | [页头](../../apps/web/src/components/workspace/page-header.tsx)设置 `drag` 区域，[交互按钮](../../apps/web/src/components/workspace/panel-toggle.tsx)使用 `no-drag` |

全屏状态来自原生窗口事件。最大化和全屏可能具有相同的宽度，单靠页面尺寸无法可靠区分。

### 身份与会话

两端启动时都会[验证身份](../../apps/web/src/features/auth/session.ts)。HTTP 客户端使用 `credentials: 'include'`，浏览器和 Electron 分别维护自己的 Cookie。两端登录同一账号后，通过后端访问该账号的数据。

| 场景         | Web                      | 桌面端                                                            |
| ------------ | ------------------------ | ----------------------------------------------------------------- |
| 从后台返回   | 页面重新可见时触发校验   | 合并失焦和隐藏事件，离开至少 1 小时且重新可见、聚焦后触发恢复检查 |
| 恢复检查     | 调用 `verify()`          | 就绪状态静默复核，服务不可用时重新验证                            |
| 本地会话存储 | 使用当前浏览器的站点存储 | 使用与后端源地址绑定的持久化 Session                              |

**为什么桌面端还要分区？** 不同部署的安装包都使用相同的页面来源 `app://mastra-shell`。[Session 工厂](../../apps/desktop/electron/service.ts)用规范化后端 Origin 的 SHA-256 摘要生成分区名，让不同服务的 Cookie 和站点存储彼此隔离。

```text
同一桌面应用数据目录
├─ https://a.example.org  → persist:flp-<摘要 A> → 服务 A 的会话与缓存
└─ https://b.example.org  → persist:flp-<摘要 B> → 服务 B 的会话与缓存
```

每个后端源地址对应一个分区。同一后端内切换账号时，仍由[工作区生命周期](../../apps/web/src/app/workspace/use-workspace-lifecycle.ts)处理身份变化。未打包的桌面开发版另用带 `-dev` 后缀的数据目录。

### 可观测性

| 差异     | Web                                                         | 桌面端                                                                                                                 |
| -------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 配置来源 | 运行时读取 `/rum-config.json`                               | 经 `window.diagnostics.read()` 读取主进程配置                                                                          |
| 采集入口 | [浏览器适配器](../../apps/web/src/app/telemetry/browser.ts) | [渲染进程适配器](../../apps/web/src/app/telemetry/electron.ts)和[主进程 SDK](../../apps/desktop/electron/telemetry.ts) |

两端共用页面访问和错误采集入口，按构建目标动态加载适配器。采集边界见[可观测性设计](observability-design.md#云端采集)，配置与验证见[配置指南](../operation/observability.md)。

## 麦克风授权与音频采集

在复述页面点击录音时，macOS 桌面端会多做一次系统授权检查。下图展示通过授权后的采集路径，浏览器和未提供桥接接口的桌面端跳过可选分支。

```mermaid
sequenceDiagram
    participant R as 共享录音模块
    participant P as Preload
    participant M as Electron 主进程
    participant O as macOS
    opt 主框架提供 desktopMicrophone
        R->>P: request()
        P->>M: microphone:request
        M->>M: 校验发送窗口、主框架和页面地址
        M->>O: 读取麦克风授权状态
        opt 状态为 not-determined
            M->>O: 请求系统授权并重新读取状态
        end
        M-->>P: 授权状态
        P-->>R: 返回结果
        Note over R: 仅 granted 且未取消时继续
    end
    R->>R: getUserMedia 获取音频流
    R->>R: AudioWorklet 处理单声道 PCM
```

| 环节                                                                   | 负责什么                                                                   |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| [Preload](../../apps/desktop/electron/preload.ts)                      | 仅在 macOS 主框架暴露 `desktopMicrophone.request()`                        |
| [系统授权](../../apps/desktop/electron/microphone-status.ts)           | 已有决定时直接返回状态。拒绝、受限或结果未知时，录音模块给出对应提示并停止 |
| [Electron 媒体权限](../../apps/desktop/electron/microphone.ts)         | 单独校验媒体请求，要求可信主框架且只申请音频                               |
| [共享录音模块](../../apps/web/src/features/retelling/audio/capture.ts) | 调用浏览器媒体 API，建立音频处理节点。麦克风授权独立于监控开关             |

因此，系统授权成功后仍可能在获取媒体流时失败。排查时应分别检查系统授权、Electron 媒体权限和设备采集。

## Electron 安全机制

桌面应用把原生能力限制在明确的入口。页面可以请求一次麦克风授权，无法通过这个接口自行选择 IPC 通道。

| 边界                                                   | 当前实现                                                                                                               |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| [渲染进程](../../apps/desktop/electron/main.ts)        | 开启 `contextIsolation` 与 `sandbox`，关闭 `nodeIntegration`                                                           |
| [Preload 桥接](../../apps/desktop/electron/preload.ts) | 按主框架和平台暴露具体方法。诊断订阅返回取消函数                                                                       |
| 主进程 IPC                                             | 核对发送方属于当前主窗口、发送框架是主框架、页面地址受信任，再处理授权或诊断请求                                       |
| [页面导航](../../apps/desktop/electron/navigation.ts)  | 当前窗口只允许受信任来源。其他 HTTP(S) 地址交给系统浏览器，其余协议阻止。新窗口请求统一拒绝，外部 HTTP(S) 链接另行打开 |

窗口导航与业务请求分别受控。允许页面向后端发起 API 请求，不代表该地址可以在应用窗口内替换当前页面。

## 构建与交付

```mermaid
flowchart TD
    W["apps/web"] --> V["Vite Web 构建"]
    V --> C["部署静态文件到 Web 服务器"]
    W --> D["Vite 桌面构建"]
    D --> R["复制 out 到 resources/web，排除源码映射"]
    E["Electron 主进程和 Preload"] --> B["esbuild 生成 main.cjs 与 preload.cjs"]
    R --> P["electron-builder"]
    B --> P
    P --> M["macOS DMG"]
    P --> N["Windows NSIS 安装程序"]
```

| 项目                                       | Web                                         | 桌面端                                                                                            |
| ------------------------------------------ | ------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 源码开发                                   | `pnpm dev`                                  | 两个终端分别运行 `pnpm dev:backend` 和 `pnpm dev:desktop`                                         |
| [Vite 构建](../../apps/web/vite.config.ts) | `pnpm --filter web build`，资源基路径为 `/` | [桌面构建入口](../../apps/web/scripts/build-desktop.mjs)设置 `DESKTOP_BUILD=1`，资源基路径为 `./` |
| 页面读取的构建标识                         | `VITE_DESKTOP_BUILD` 为空字符串             | `VITE_DESKTOP_BUILD` 为 `'1'`                                                                     |
| 更新界面                                   | 部署新的静态资源                            | 构建并分发新的安装包                                                                              |

[桌面打包脚本](../../apps/desktop/scripts/package-build.mjs)把同一个后端地址传给[渲染资源构建](../../apps/desktop/scripts/package-resources.mjs)和[主进程构建](../../apps/desktop/scripts/build-main.mjs)，保证页面请求目标与 Session 分区依据一致。[安装包](../../apps/desktop/electron-builder.yml)包含渲染资源与桌面进程代码，Agent 单独部署。

- **本地自托管**用 `pnpm package:desktop` 读取 `.env.selfhost`，本地脚本调用 macOS 打包目标。
- **云端发布**由[桌面工作流](../../.github/workflows/desktop.yml)读取 Actions Variables，分别构建 macOS arm64、macOS x64 和 Windows x64 安装包。

## 跨端开发原则

| 新需求                     | 优先修改                                               | 验证重点                                           |
| -------------------------- | ------------------------------------------------------ | -------------------------------------------------- |
| 两端一致的业务功能         | 共享页面、业务模块和接口契约                           | 相同操作在两端得到一致结果                         |
| 仅窗口布局不同             | 布局 Hook 和样式                                       | 浏览器、桌面窗口、全屏及侧栏折叠                   |
| 部分平台可用的原生能力     | 主进程实现权限检查，Preload 暴露最小接口，前端检测能力 | 接口缺失、用户拒绝、取消和授权成功                 |
| 涉及地址、登录态或资源路径 | 共享地址解析、桌面 Session、打包配置                   | 分别验证开发服务器和安装包，切换服务后检查会话隔离 |

开发服务器能正常打开页面，只验证了 HTTP 加载路径。涉及本地资源、原生权限或分区的改动，还要在安装包里验证 `app://` 入口。
