# Electron 桌面端外壳设计

日期：2026-12-10
状态：待批准

## 背景与意图

当前项目由两个独立应用组成：

- `apps/web`：Next.js 16 + assistant-ui 的聊天 UI，**已经是纯 HTTP 客户端**。所有请求经 `lib/api.ts` 走 `NEXT_PUBLIC_MASTRA_URL`（默认 `http://localhost:4111`），没有 Next 服务端路由、Server Actions，只有一个客户端页面。附件走本地 `Blob` URL，不依赖任何同源接口。
- `apps/agent`：Mastra 1.87 服务，提供 `/chat/personalAssistant`、会话分页、上下文用量、知识文档工作流等自定义路由，libsql 存储（`file:./data/mastra.db`），知识文档写入 `KNOWLEDGE_DOCS_DIR`，CORS 白名单当前硬编码为 `http://localhost:3000`。

用户希望把当前项目装进 Electron 壳，做成可双击启动的桌面应用；同时 UI 侧保持独立，后续仍能单独部署 Web 端。

因为两端本来就通过 HTTP 解耦，桌面化不需要重构业务代码，只需要新增一个外壳应用 + 少量可配置化改造。

## 目标

- 新增 `apps/desktop`：Electron 外壳，双击启动即拉起内置 Agent 服务与 UI，无需用户额外开两个终端。
- 桌面端完全自包含：不依赖任何托管服务，除模型 API 外可离线使用。
- UI 源码保持单一来源（`apps/web`），不引入 Electron 依赖；同一份代码继续支持 Web 部署。
- 开发体验保持 `pnpm dev:desktop` 一条命令；打包产出本机可用的未签名 `.app` / `.dmg`。
- 数据落在系统用户目录（`userData`），升级应用不丢会话与知识文档。

## 非目标

- 不做代码签名、公证、自动更新、多平台（Windows/Linux）打包。
- 不做应用内设置页（模型 key 通过配置文件 + 首次启动引导处理）。
- 不做桌面端专属功能（托盘常驻、全局快捷键、系统通知、本地文件选择器接管）。
- 不迁移已有的 `data/knowledge-docs`、`data/mastra.db`（桌面端从空数据起步）。
- 不改变 Agent 的鉴权模型（仍然只有 resourceId 归属校验）。

## 反目标（即使能跑也算失败）

- 为了桌面端而 fork 一份 UI，或让 `apps/web` 依赖 Electron API。
- 应用退出后残留 Agent 子进程占着端口与数据库文件。
- 在应用内点击回答里的外链，把整个窗口导航走、回不到 UI。
- 桌面端把数据库/文档写进安装目录（升级或重装即丢数据，且签名后目录只读）。
- 打包结果依赖开发者机器上已存在的 `.env` 或全局 `node`。

## 约束

- `apps/web` 的 `MASTRA_URL` 是构建期常量（`NEXT_PUBLIC_*`），桌面端端口在运行期才确定 → 必须支持运行期注入。
- `next.config.ts` 开启了 `cacheComponents` / `partialPrefetching`，`output: 'export'` 的兼容性未验证。
- `mastra build` 产物（`.mastra/output`，约 29MB）是"半打包"：内部 `import` 仍保留 `@mastra/*`、`zod`、`@libsql/client` 等裸模块，运行时需要 `node_modules`。
- `@libsql/darwin-arm64` 是原生模块（napi-rs 预编译），放进 asar 内会加载失败。
- Agent 服务的 `server.cors.origin` 与默认端口目前写死；`resolveStorageUrl` / `resolveKnowledgeDocsDir` 已支持绝对路径，`PORT` 环境变量已被 Mastra 内置服务读取。
- pnpm workspace 已覆盖 `apps/*`，新应用自动纳入；现有脚本均以 `--filter` 组织。

## 方案对比

三个决策点在设计前已与用户确认。

### 1. Agent 运行方式 → 选定：内置本地服务

- **选定 A：Electron 主进程拉起打包后的 Mastra 服务。** 桌面端自包含、离线可用；代价是打包要带上 Agent 运行时与原生模块、并处理端口与 CORS。
- 否决 B（薄壳连远端）：必须有可访问的服务，桌面端无法离线自用，与"桌面应用"的诉求不符。
- 否决 C（本地 + 远端双模式）：需要设置 UI、双路径配置与额外测试，本轮收益不足；B 的形态可在以后以"远端 URL 覆盖"的低成本方式叠加。

### 2. UI 加载方式 → 选定：静态导出 + 自定义协议

- **选定 A（`output: 'export'` + `app://` 协议）。** 无第二个 Node 服务、启动快、包体小；产物 `out/` 还能直接当静态 Web 站部署。代价是需要运行期注入 Agent 地址、需要验证 Next 16 的 `cacheComponents` 与静态导出的兼容性。
- 否决 B（内置 `next start`）：行为与 Web 完全一致、UI 零改动，但要把整棵生产 `node_modules` 塞进应用、启动明显变慢、多一个常驻进程，收益与代价不成比例。

### 3. 交付范围 → 选定：开发可用 + 本机打包

- **选定 A：`pnpm dev:desktop` 跑通 + 未签名 `.app`/`.dmg`。**
- 否决 B（仅 dev）：无法验证打包后的路径、原生模块、资源定位等真实风险。
- 否决 C（含签名与更新）：需要 Apple 证书与分发渠道，本轮信息不足。

### 4. 关窗行为 → 选定：关窗即退出

- **选定 A：关闭最后一个窗口即退出应用，Agent 子进程随之终止。** 与“不做托盘常驻”一致，让“无残留进程”可验收；代价是偏离 macOS 上 Cmd+W 只关窗的惯例。
- 否决 B（保留 Dock 常驻）：更符合 macOS 习惯、二次启动更快，但后台常驻占用端口与数据库，需要额外“彻底退出”入口。

## 总体架构

```
┌────────────────────────────── Electron (apps/desktop) ──────────────────────────────┐
│ main 进程                                                                           │
│  ├─ 读取 userData/settings.json + 进程环境变量 → 运行时配置                          │
│  ├─ 选端口 → spawn Agent 子进程（ELECTRON_RUN_AS_NODE=1，Node 侧同 Electron 内核）    │
│  ├─ 注册 app:// 协议 → 从 Resources/web 提供静态 UI                                    │
│  ├─ preload 向页面注入 { mastraUrl }                                                  │
│  ├─ 外链/导航拦截：http(s) 交给系统浏览器，禁止窗口内导航                                │
│  └─ 生命周期：等待端口就绪 → 建窗；关最后一个窗口即退出并终止子进程                       │
│                                                                                     │
│ BrowserWindow (app://mastra-shell)  ── fetch ──▶  http://127.0.0.1:<port>            │
│                                                     Agent 子进程 (Mastra server)     │
│                                                     ├─ userData/data/mastra.db      │
│                                                     └─ userData/knowledge-docs      │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

Web 部署路径完全不变：`out/` 静态托管 + 独立的 Mastra 服务（`NEXT_PUBLIC_MASTRA_URL` 指向它）。

## UI 侧改动（`apps/web`，保持独立）

只改三处，且都不引入 Electron 依赖：

1. `lib/config.ts`：Agent 地址解析顺序改为 **运行期注入 → `NEXT_PUBLIC_MASTRA_URL` → `http://localhost:4111`**。

   ```ts
   declare global {
     interface Window {
       __DESKTOP_CONFIG__?: { mastraUrl?: string }
     }
   }

   const runtimeUrl =
     typeof window !== 'undefined' ? window.__DESKTOP_CONFIG__?.mastraUrl : undefined

   export const MASTRA_URL =
     runtimeUrl ?? process.env.NEXT_PUBLIC_MASTRA_URL ?? 'http://localhost:4111'
   ```

   `CHAT_ENDPOINT` 依赖 `MASTRA_URL`，跟随生效。Web 端未注入时行为与现在完全一致。

2. `next.config.ts`：新增桌面构建分支（环境变量开关，默认关闭）。

   ```ts
   const desktop = process.env.DESKTOP_BUILD === '1'
   export default {
     ...,
     output: desktop ? 'export' : undefined,
     trailingSlash: desktop || undefined,
   }
   ```

   `trailingSlash` 让静态产物按目录索引落盘，`app://` 协议的路径映射更简单。桌面构建若因 `cacheComponents` 报错，**仅在 `desktop` 分支关闭 `cacheComponents`/`partialPrefetching`**，Web 构建保持原配置。

3. `package.json`：新增 `"build:desktop": "DESKTOP_BUILD=1 next build"`。

## 桌面外壳（`apps/desktop`）

### 目录结构

```
apps/desktop/
  package.json
  electron-builder.yml
  tsconfig.json
  vitest.config.ts
  electron/
    main.ts            # 应用生命周期、单实例、窗口、外链/导航拦截、退出清理
    agent-process.ts   # 选端口、spawn/等待就绪/终止子进程、日志重定向
    app-protocol.ts    # app:// 协议注册与静态文件映射（含路径穿越防护）
    settings.ts        # settings.json 读取/首次生成的模板、环境变量合并
    preload.ts         # contextBridge 注入 { mastraUrl }
  scripts/
    build-main.mjs     # esbuild 打包 main/preload → dist/*.cjs
    package-resources.mjs  # 产出 Resources/web 与 Resources/agent
  dist/                # 构建产物（不入库）
  release/             # 打包产物（不入库）
```

主进程与 preload 用 esbuild 打成 CJS（`dist/main.cjs`、`dist/preload.cjs`），避免 asar 内 ESM 解析与 Electron 版本差异问题；业务逻辑写在 TS 里，便于 vitest 单测。

### 端口选择

- 首选 `14111`（避开 `mastra dev` 的 4111），被占用则顺序探测 `14111..14211`，全部占用则弹原生错误框退出。
- 端口只在主进程内使用，通过 preload 注入页面，因此**不需要固定端口**。

### Agent 子进程

- 启动方式：`spawn(process.execPath, [agentEntry], { env: { ELECTRON_RUN_AS_NODE: '1', ...agentEnv }, cwd: agentRoot })`。复用 Electron 自带 Node，不依赖用户机器上的 `node`。
- 进程环境变量：
  - `PORT`：选中的端口。
  - `CORS_ORIGINS`：生产为 `app://mastra-shell`（见下）；开发态不 spawn，沿用 `http://localhost:3000`。
  - `MASTRA_STORAGE_URL=file:<userData>/data/mastra.db`
  - `KNOWLEDGE_DOCS_DIR=<userData>/knowledge-docs`
  - 模型配置：`OPENAI_BASE_URL`、`OPENAI_PROVIDER_NAME`、`OPENAI_API_KEY`、`MODEL_ID`、`DEEPSEEK_API_KEY`（来自 settings.json，进程环境变量优先，便于开发调试）。
- 就绪判定：轮询 TCP 连接 `127.0.0.1:<port>`，成功后再建窗，避免首屏请求打空；超时（10s）提示并退出。
- 日志：stdout/stderr 重定向到 `userData/logs/agent.log`，便于排障。
- 退出：`before-quit` 时 `SIGTERM`，3s 后 `SIGKILL`；`app.requestSingleInstanceLock()` 防多实例抢数据库。
- 生命周期：`window-all-closed` 直接 `app.quit()`（不保留 Dock 常驻），因此关最后一个窗口即终止子进程；单实例锁命中时只聚焦已有窗口，不再命起第二个 Agent。

### 外链、下载与导航

当前 UI 的回答链接被自定义组件接管，但图片/文件卡片使用 `target="_blank"`；如果主进程不处理，点击会把窗口导航走或开出无工具栏的新窗口。因此：

- `will-navigate`：只允许 `app://mastra-shell` 前缀，其余 `http(s)`/自定义协议一律 `preventDefault()` 并 `shell.openExternal()`。
- `setWindowOpenHandler`：一律返回 `{ action: 'deny' }`，`http(s)` 交给 `shell.openExternal()`。
- 下载：不拦截，沿用 Electron 默认（系统保存对话框）；不引入额外目录或进度 UI。
- 窗口内禁用右键“在新窗口中打开”类导航（由上述两个钩子统一兼顾）。

### 静态 UI 服务（`app://`）

- 启动前 `protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }])`。
- 窗口加载 `app://mastra-shell/index.html`，因此页面 origin 是 `app://mastra-shell`。
- `protocol.handle('app', ...)`：URL pathname 映射到 `Resources/web` 下的文件；无扩展名回退 `index.html`（配合 `trailingSlash`）；解析后必须仍在根目录内（防穿越）；`Content-Type` 按扩展名给出。

### CORS

Agent 的 CORS 白名单改为环境变量驱动：

```ts
const corsOrigins = (process.env.CORS_ORIGINS ?? 'http://localhost:3000')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean)
```

`server.cors.origin` 使用该数组。桌面生产传 `app://mastra-shell`，开发与 Web 端维持 `http://localhost:3000`，现有测试行为不变（默认值即旧值）。

### 运行时配置与首次启动

- `userData/settings.json`：

  ```json
  {
    "openaiBaseUrl": "https://api.openai.com/v1",
    "openaiProviderName": "openai-compatible",
    "openaiApiKey": "",
    "modelId": "gpt-4o-mini",
    "deepseekApiKey": ""
  }
  ```

- 首次启动若文件不存在则写入上述模板。
- 引导的硬条件只有**聊天模型**的 `openaiApiKey`：它为空时弹原生对话框说明配置文件路径，提供"打开配置文件"与"退出"两个按钮。
- `deepseekApiKey` 只服务 `web-search` 工具，为空不阻断启动、也不发起引导（缺 key 时该工具调用失败，与当前开发态行为一致）；本轮不为它增加 tool 条件装配。
- 应用菜单包含：`重新加载`、`打开配置文件`、`重启 Agent 服务`（改完配置后应用，不重启整个应用）、`打开数据目录`。

### 打包（electron-builder）

`package-resources.mjs` 依次：

1. `pnpm --filter web build:desktop` → `apps/web/out` → 复制到 `apps/desktop/resources/web`。
2. `pnpm --filter agent build` → `apps/agent/.mastra/output` → 复制到 `apps/desktop/resources/agent/`。
3. `pnpm --filter agent deploy --prod --legacy apps/desktop/resources/agent` 生成自包含生产依赖（`.mastra/output` 的裸 import 由它提供）。

`electron-builder.yml` 要点：`files: [dist/**, package.json]`；`extraResources` 把 `resources/web`、`resources/agent` 放到 `Contents/Resources`（**在 asar 之外**，原生模块与原生二进制不受 asar 影响）；`mac.target: [dmg, dir]`，`identity: null`（未签名）。资源根在运行时按 `process.resourcesPath` 解析，开发态回落仓库路径。

## 开发工作流

- 根 `package.json` 新增（新增 devDeps：`concurrently`、`wait-on`）：

  ```json
  "dev:desktop": "dotenv -e .env -- concurrently -n agent,web,shell \"pnpm --filter agent dev\" \"pnpm --filter web dev\" \"wait-on tcp:127.0.0.1:3000 tcp:127.0.0.1:4111 && pnpm --filter desktop dev\"",
  "package:desktop": "pnpm --filter desktop package"
  ```

- 开发态：Electron 不 spawn Agent，加载 `http://localhost:3000`，preload 注入 `mastraUrl = http://localhost:4111`；现有 `.env` 与 CORS 默认值直接生效，无需改动。
- 生产态：加载 `app://mastra-shell`，spawn 内置 Agent。

## 失败模式与既有降级规则

设计上给定判定条件，实现时命中即切换，无需再确认：

| 风险 | 判定 | 处理 |
| --- | --- | --- |
| `output: 'export'` 与 `cacheComponents` 冲突 | `build:desktop` 报配置错误或产物缺页 | 仅在桌面分支关闭 `cacheComponents`/`partialPrefetching`，Web 构建不变 |
| 静态导出因 `cacheComponents` 之外的原因阻断（chunk/RSC 载荷/懒加载资源） | `build:desktop` 失败且关闭 `cacheComponents` 后仍失败 | **停下来回报**：附具体报错与回退 `next start` 方案的代价，等待决定；不自行改选已被否决的方案 |
| `pnpm deploy` 在本仓库不可用 | 命令报错或产物缺依赖 | 在临时目录按 agent 生产依赖 `pnpm install --prod` 生成等价目录 |
| `app://` 请求未带期望 Origin 或预检失败 | 桌面端首个 POST 被 CORS 拦截 | 主进程 `session.defaultSession.webRequest.onHeadersReceived` 仅对 Agent 端口注入 CORS 响应头 |
| libsql 原生模块加载失败 | Agent 启动即报 cannot find native binding | 确认 `resources/agent` 在 asar 外且架构匹配；仍失败则回退为随包附带 Node 侧车二进制 |

## 测试与验收

单测（vitest）：

- `apps/web`：`lib/config.ts` 运行期注入优先、无注入时回落环境变量/默认值。
- `apps/agent`：`CORS_ORIGINS` 解析（单值/多值/空值回落默认）。
- `apps/desktop`（node 环境）：端口探测、`app://` 路径映射与穿越防护、`settings.json` 合并规则、`buildAgentEnv` 输出路径。

人工验收：

1. `pnpm dev:desktop` 打开窗口，对话可流式输出，会话列表分页正常。
2. `pnpm package:desktop` 产出 `.app`，双击：Agent 自动启动，首启弹出配置引导；填入 key 后重启服务可正常对话。
3. 重启应用后会话历史、知识文档仍在（`userData` 内）。
4. 关闭主窗口后应用退出，无残留进程、端口释放干净。
5. 点击回答中的外链：在系统浏览器打开，应用窗口不导航、不弹新窗口。
6. `pnpm dev:web` + `pnpm dev:agent` 与 `pnpm build` 行为与改动前一致。

## 留给实现者

- 具体的 Electron / electron-builder 版本号、esbuild 打包参数。
- `pnpm-workspace.yaml` 的 `allowBuilds` 需放行 `electron`（pnpm 11 默认禁止依赖的 postinstall，不放行则下载不到 Electron 二进制）。
- `app://` 处理器内部的 MIME 表与缓存头细节。
- 菜单文案与窗口默认尺寸（建议 1200×800，最小 960×640）。
- 首次启动引导文案。

## 实施记录（2026-12-10）

- `output: 'export'` 与 `cacheComponents` 确认不兼容（Next 16 报 `cacheComponents` is not yet supported with `output: "export"``）：桌面分支关闭 `cacheComponents`/`partialPrefetching`，Web 构建保持原配置。
- `mastra build` 现在会把生产依赖装进 `.mastra/output/node_modules`（产物自包含），因此打包不再需要 `pnpm deploy`；`electron-builder` 的 `extraResources` 会丢弃 `resources/agent` 顶层的 `node_modules`，所以运行目录定为 `Resources/agent/server`。
- 打包体积：`.app` 约 484MB（Electron ≈250MB + agent 运行时 ≈187MB + 静态 UI ≈21MB）。
- Electron 二进制：pnpm 不会自动跑其 postinstall，且直连 GitHub release 会失败；开发机需 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js`。每次 `pnpm install` 后需重跑。
- `pnpm dev:desktop` 依赖 3000/4111 空闲；已有 dev 服务在跑时会直接失败。
- 人工验收中“外链点击”与“真实双击安装包”仍需人眼确认，自动化只覆盖了导航决策函数与打包产物启动。
