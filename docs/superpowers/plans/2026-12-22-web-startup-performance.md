# Web 首屏加载优化第一阶段实现计划

> **面向代理式工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans，逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 缩短游客首页、新对话和历史会话可操作前的等待，用同条件实测判断是否结束优化。

**架构：** 按现有身份挂载条件和实际页面需求加载代码。复用局部加载、失败恢复和预加载机制，保留工作区、聊天及文档的状态所有者。静态资源压缩缓存与前端分包可独立回退。

**技术栈：** pnpm 11.28.5、React 19、Vite 8、TanStack Router、Vitest、Playwright、Caddy 2、Electron。

**规格：** [已确认的两阶段设计](../specs/2026-12-22-web-startup-performance-design.md)，本计划仅执行第一阶段。

## 全局约束

- 基线为 `main@afcf748`。按根目录 AGENTS.md，在 `perf/web-startup` 当前工作区用 executing-plans 顺序执行，不创建 worktree 或子代理。执行完整计划时每个 Task 独立提交一次，仅暂存该任务列明的文件和本计划对应的完成记录。计划评审期间不提交。
- 所有命令从仓库根目录运行。下文 `src/`、`scripts/` 在 Web 任务中相对于 `apps/web/`。遵守 [Web 约定](../../../apps/web/AGENTS.md) 和 [架构](../../../apps/web/ARCHITECTURE.md)。沿用锁文件，不增加依赖。L2 结构调整，不改变模块关系、架构检查、API、业务请求时序、身份校验、会话选择或运行时生命周期。第二阶段和 L3 调整须另行确认。
- 入口和路由组装功能。功能可引用共享组件，其他功能不导入 chat 内部。assistant-ui 仅直接依赖模块内、第三方、components/ui 和 lib/utils 的 cn。动态导入使用可静态分析的字符串字面量。修改 Web 引用后运行 `pnpm --filter web check:deps`，期望零新增依赖违规、循环或豁免。核对生产构建静态依赖和真实请求，Vitest 不加载 Vite 路由插件。
- 保留 hash 路由、首帧主题字号和桌面相对路径，不手改 `src/routeTree.gen.ts`。预加载只取代码，禁用全量闲时预取。错误局部恢复，不自动刷新。Scope 失效后不得挂载旧内容，身份复核保留遮罩下的工作区。
- 建议冷/热 P90 上限为游客 1.5/1 秒、新对话 2/1 秒、首页恢复与指定会话各 2.5/1.5 秒。首屏实际请求 JS 去重 gzip 预算为游客 400 KB、普通登录聊天 800 KB（十进制）。以实机体验和功能正确性决定是否结束，超预算不触发重构。
- 可重复测量使用独立测试部署和合成账号。原始样本在仓库 `artifacts/web-startup/`，不提交身份、请求正文、登录凭据或浏览器状态。执行记录只写本计划对应任务的脱敏汇总。工作区外的线上部署不在本计划范围。

## 审查重点

- 游客已输入文本后登录，工作区尚未加载完就切换账号，原草稿不能落入新账号，正常登录只移交一次（Task 3）。
- 从设置返回仍在生成的对话，消息流和草稿继续保留，预加载不启动请求或录音（Task 4）。
- 弱网时编辑器尚未就绪就快捷保存或切换文档，不能覆盖正文，首个有效保存包含最新输入（Task 5）。
- 流式推理先出现、正文稍后到达，渲染器只加载一次，消息不丢失，滚动位置稳定（Task 6）。
- 旧标签页打开已被新版本移除的分包，404 不长期缓存，页面保留可复制的输入，用户决定何时刷新（Task 2、3、7）。

## 文件与交付顺序

| 任务 | 文件范围与职责                                                                                                                                      |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | 新增 `apps/web/scripts/startup.browser.mjs`、`startup-metrics.mjs`、`startup-metrics.test.mjs`，采集导航、请求与分位数。本计划记录前后对照          |
| 2    | `docker/selfhost/Caddyfile` 与 `docker/selfhost/tests/proxy.test.mjs`，静态资源协商与缓存                                                           |
| 3    | 新增 `src/components/ui/async-view.tsx` 及同名测试，修改 `src/app/workspace/workspace-gate.tsx`、`src/app/app-shell.tsx` 和对应测试，隔离登录工作区 |
| 4    | 新增 `src/app/page-loaders.ts` 及测试，修改侧栏、外壳、工作区入口和 `src/routes/` 对应页面，保留导航契约                                            |
| 5    | 新增 `src/components/markdown/async-markdown-editor.tsx`，修改编辑器、知识库和聊天文档调用方及测试，复用同一编辑器分包                              |
| 6    | 新增 `src/components/assistant-ui/elements/async-markdown-text.tsx`，修改正文、推理入口和 Markdown 测试，隔离消息渲染依赖                           |
| 7    | `apps/web/ARCHITECTURE.md` 和本计划，记录最终边界、回归证据、停止决定及回退路径                                                                     |

---

### Task 1：建立可重复的首屏基线

**文件：** 创建上表 Task 1 三个脚本，更新本计划的基线记录。参考 `apps/web/scripts/retelling.browser.mjs` 的 Playwright 用法，使用生产构建和真实测试代理。

**接口：** `startup-metrics.mjs` 导出 `summarize(ms: number[]): { median: number, p90: number }` 和 `gzipBytes(files: Map<string, Uint8Array>): number`。浏览器脚本接收 `STARTUP_URL`（测试站点源）、`STARTUP_STATE`（已登录的测试状态文件）、`STARTUP_THREAD`（测试会话 ID）、`STARTUP_LAST_TEXT`（合成末条消息的唯一文本）、`STARTUP_DOCUMENT`（可读取的合成文档 ID）、`STARTUP_LABEL=before|after`。输出到仓库 `artifacts/web-startup/<label>/`。

- [x] 写测试，锁定排序、偶数中位数、最近秩 P90 和按完整资源 URL 去重。失败样本单报，不得丢弃失败后给出达标结论。

```js
assert.deepEqual(summarize([10, 2, 3, 4, 5, 6, 7, 8, 9, 1]), {
  median: 5.5,
  p90: 9,
})
assert.throws(() => summarize([]))
const body = Buffer.from('chunk')
assert.equal(
  gzipBytes(
    new Map([
      ['/a.js', body],
      ['/a.js', body],
    ]),
  ),
  gzipSync(body).length,
)
```

- [x] 运行 `pnpm --filter web exec node --test scripts/startup-metrics.test.mjs`，确认缺少模块。实现统计函数并重跑，预期全绿。
- [x] 使用 Chromium CDP 记录请求起止、缓存来源、实际传输字节、FCP、脚本解析与执行、身份、列表、历史和页面可用时间。用导航起点统一时钟。对可用前已发起的 JS 读取解码内容后按 URL 去重 gzip，含预加载和动态分包，缓存命中也计入代码预算。跟踪网络时不启用会禁用缓存的 Playwright 路由拦截。
- [x] 脚本用独立上下文分别访问 `/#/` 游客、`/#/chat/new`、登录态 `/#/` 恢复和 `/#/chat/<id>` 直达。恢复场景先访问目标会话写入上次位置，再清资源缓存。每次完整导航前回到空白页，避免仅改变 hash。热测在同一上下文正常重载，恢复场景须再次完整访问原始 `/#/`，不能刷新重定向后的地址。
- [x] 游客等待身份请求完成及登录入口可见。登录态确认目标地址和正确工作区，历史场景另等末条消息进入视口且骨架消失。对可见的“消息输入框”填入测试文本并确认下一帧仍保留，登录场景检查“发送消息”按测试账号正常启用，随后清空，不发送。超时或错误记失败。另记登录后首次打开设置、复述、知识库详情到可操作的耗时，不混入首屏。
- [x] 用 `pnpm --filter web build --manifest` 在未改产品代码时生成基线，留存 `apps/web/out` 的副本及对应构建信息到 `artifacts/web-startup/before/`。让测试代理提供同版页面，确认入口哈希与测量构建一致。使用相同设备、账号、固定会话、浏览器和服务端，下行 10 Mbps、上行 5 Mbps、RTT 80 ms、CPU 不降速，四场景各冷、热 10 次。运行 `STARTUP_LABEL=before pnpm --filter web exec node scripts/startup.browser.mjs`，核对 80 条结果、各组中位数和 P90、异常样本及慢请求。未能复现真实环境时标明限制。
- [x] 记录静态导入链与实际加载差异、首屏字节和首次打开功能耗时。执行时把本计划和对应已确认设计一同纳入首次提交。提交 `test(web): 建立首屏可用时间和资源基线`。

### Task 2：独立验证静态压缩与缓存

**文件：** 修改 `docker/selfhost/tests/proxy.test.mjs`、`docker/selfhost/Caddyfile`。

**接口：** 保留现有 `@page`、`@api` 和最终文件服务的匹配顺序。成功的哈希资源响应为 `Cache-Control: public, max-age=31536000, immutable`，HTML 为 `no-cache`。静态 HTML、JS、CSS 和 SVG 按请求协商 gzip，API 不套用以上策略。

- [x] 扩展已有 `withProject` 测试，从 HTML 提取实际 JS、CSS。分别发送 gzip 与 identity 请求，核对解码后内容一致、编码与 Vary 正确。检查根地址、改写页及直接访问 index.html 的重新验证，测试不存在但文件名带哈希的资源。

```js
assert.equal(gzip.headers.get('content-encoding'), 'gzip')
assert.match(gzip.headers.get('vary') ?? '', /Accept-Encoding/i)
assert.equal(identity.headers.get('content-encoding'), null)
assert.equal(missing.status, 404)
assert.doesNotMatch(
  missing.headers.get('cache-control') ?? '',
  /immutable|max-age=31536000/,
)
```

- [x] 运行 `node --test docker/selfhost/tests/proxy.test.mjs`，确认原配置缺少响应头。Docker 不可用时记录环境阻断，不能把基础设施错误当作断言失败。
- [x] 在静态处理分支匹配文本和实际 Vite 哈希命名，按成功响应设置不可变缓存，排除未哈希文件、错误页和接口。保留代理透传、流式取消和 WebSocket 握手。
- [x] 重跑上述命令，确认两种站点地址均通过 Caddy 校验，缺失资源、同名页面和 API、事件流取消与 WebSocket 断言全绿。提交 `perf(web): 启用静态资源压缩和版本缓存`。

### Task 3：隔离登录工作区并提供局部重试

**文件：** 创建 `src/components/ui/async-view.tsx`、`async-view.test.tsx`。修改 `src/app/workspace/workspace-gate.tsx`、`workspace-gate.test.tsx`、`src/app/app-shell.tsx`、`app-shell.test.tsx`。保留 `src/app/providers/workspace-providers.tsx` 和 `use-workspace-lifecycle.ts` 的职责。

**接口：** 在 ui 内导出 `createAsyncView<P extends object>(load: () => Promise<{ default: ComponentType<P> }>, label: string): { View: ComponentType<P>, preload: () => Promise<void> }`。模块级创建，命名导出映射为 default。把加载状态与已解析组件按模块共享，业务 props 和错误呈现归各实例。预加载调用方处理拒绝，不弹出未访问页面的错误。

- [x] 先写并发、失败重试及卸载晚到测试。以可手动完成的 Promise 阻塞加载，在真实门控测试模拟游客 → A → 退出 → B，断言 A 从未显示，正常登录草稿仅移交一次，复核期间已挂载工作区实例不变。

```tsx
const view = createAsyncView(load, '工作区')
await Promise.all([view.preload(), view.preload()])
render(<view.View />)
expect(load).toHaveBeenCalledTimes(1)
expect(await screen.findByText('已就绪')).toBeVisible()
```

- [x] 运行 `pnpm --filter web test async-view workspace-gate app-shell desktop-offline app-storage-failure`，确认缺少工厂或原静态引用过早加载。
- [x] 仅捕获模块导入失败。等待中显示局部 status，失败提供 alert、重试及保留输入后手动刷新提示。清除失败的 Promise，使再次调用确实执行加载函数。测试先拒绝再成功、连续失败不 reload、业务组件异常不会被误判为分包失效。
- [x] WorkspaceGate 只在 `mounted !== null` 时渲染异步 WorkspaceProviders，保留 `key={mounted.scope.epoch}`、masked、skipSuggestions 和身份复核逻辑。AppShell 保留共享侧栏与新对话按钮，通过异步 ConversationList 隔离登录态列表，沿用现有 props。确认轻量首页未通过重导出带回运行时。将依赖异步挂载的测试改为等待真实就绪条件，保留原身份与嵌套更新断言。
- [x] 重跑上述测试、依赖检查和 `pnpm --filter web build --manifest`。核对游客首页不请求 WorkspaceProviders、ConversationRuntimeSlot 或列表实现。路由引入的编辑器在后续任务单独验证。提交 `perf(web): 按身份加载工作区并支持局部重试`。

### Task 4：拆分页面并按导航意图预加载

**文件：** 创建 `src/app/page-loaders.ts`、`src/app/page-loaders.test.ts`、`src/app/retelling-session-route.tsx`。修改 `src/app/app-sidebar.tsx`、`app-sidebar.test.tsx`、`app-shell.tsx`、`app-shell.test.tsx`、`workspace/workspace-gate.tsx`，以及 `src/routes/chat/$threadId.tsx`、`knowledge/{index,$documentId}.tsx`、`retellings/{index,$sessionId}.tsx` 和 `settings/{route,account,ai-services,appearance,conversation,models,speech,web-search,workflow}.tsx`。保留 settings/index 的跳转语义。

**接口：** 用 Task 3 的 `createAsyncView` 在应用层导出 `chatPage`、`knowledgePage`、`documentPage`、`overviewPage`、`retellingSession`、`settingsLayout` 和按八个设置路径索引的 `settingsPages`，除 retellingSession 接收 `{ sessionId: string, onBack: () => void }` 外各自保留原组件 props。导出 `preloadPage(path: string, scope: Scope): Promise<void>`。映射不导入路由树。AppSidebar 新增可选 `onIntent?: (path: string) => void`，AppShell 持有身份判断。

- [x] 写测试，逐项检查访客、离线、已登录的指针和键盘导航。设置按钮只准备缓存目标或默认 AI 服务及布局。账户按钮只准备账户及布局。未知目标和过期 Scope 不做事。

```tsx
await user.hover(screen.getByRole('button', { name: '知识库' }))
expect(onIntent).toHaveBeenCalledWith('/knowledge')
expect(screen.getByTestId('pathname')).toHaveTextContent('/chat/thread-a')
```

- [x] 运行 `pnpm --filter web test page-loaders app-sidebar app-shell workspace-gate room-page`，确认原入口不触发预加载。断言首个 hover 与后续 focus、click 复用模块，预加载不挂载页面、不请求数据、不采集声音。
- [x] 本仓库安装的 TanStack `lazyRouteComponent` 在模块丢失时可能主动刷新。选用规格允许的显式异步组件，保持 `vite.config.ts` 现有路由生成方式。路由保留参数、布局、重定向、阻塞和导航，替换页面静态导入为对应的 `.View`。`useRetelling` 静态引用采集与连接实现。把该 Hook、`useBlocker`、离开前 `drain()` 和 RoomPage 一起移入应用层 `RetellingSessionRoute` 异步视图，由文件路由传入 sessionId 和 onBack，保持相同阻塞语义。
- [x] 仅 AppShell 在已登录且非离线时传入 onIntent。侧栏通过 mouseenter 和 focus 触发，与点击导航分离。设置路径用 `getCachedSettingsRoute(scope) ?? '/settings/ai-services'`，保留游客访问外观。WorkspaceGate 首次挂载有效工作区时为 `/` 与 `/chat/<id>` 并行准备 chatPage，不等历史返回。业务运行时继续由 WorkspaceProviders 持有。
- [x] 重跑定向测试、依赖检查和生产构建。用真实路由验证设置恢复、游客外观、录音离开、聊天跨页生成、草稿和后台评估。检查游客首页与聊天没有无关页面请求，直达只获取匹配页面。沿用 Vite 公共依赖提取，记录共享块的静态引用者，禁止按全部 node_modules 合包。提交 `perf(web): 按路由和导航意图加载页面`。

### Task 5：共用异步编辑器并保护未保存内容

**文件：** 创建 `src/components/markdown/async-markdown-editor.tsx`。修改同目录 `markdown-editor.tsx`、`markdown-editor.test.tsx`，`src/features/knowledge-base/document-page.tsx`、`document-editor.tsx`、对应测试及 `src/features/knowledge-doc/knowledge-doc-panel.tsx`、`knowledge-doc-panel.test.tsx`。

**接口：** 通过 Task 3 工厂导出 `AsyncMarkdownEditor: ComponentType<MarkdownEditorProps>`、`preloadMarkdownEditor(): Promise<void>`。类型通过 import type 复用。保留 React 19 ref 和 `MarkdownEditorHandle.flush(): void`。增加可选 `onReadyChange?: (ready: boolean) => void`，以 Crepe 创建且初始只读状态同步成功为准，不能仅判断 ref 存在。

- [x] 使用延迟导入和延迟 create 的测试替身。验证进入知识库详情时文档请求与编辑器代码并行，列表和生成中面板不触发加载。加载失败保留正文和返回操作。未就绪时点击更新、确认保存和快捷键都不能提交。

```tsx
fireEvent.keyDown(window, { key: 's', ctrlKey: true })
expect(apiMocks.updateKnowledgeDocument).not.toHaveBeenCalled()
```

- [x] 运行 `pnpm --filter web test document-page document-editor knowledge-doc-panel markdown-editor`，确认静态加载或就绪前保存断言失败。
- [x] 两处使用同一异步组件，Crepe、CodeMirror 和编辑器专属样式留在实现模块内。详情在请求开始时预加载，保留只读阅读、目录、密度和编辑模式同实例。聊天只在原有 suspended 分支渲染，收起不销毁。加载错误在编辑区重试，创建失败可在局部重新创建，原草稿由父级持有。
- [x] DocumentPage 在 documentId 或 editorSession 改变时重置就绪状态，给 DocumentEditor 传入 `editorReady: boolean` 与 `onReadyChange: (ready: boolean) => void`，同步更新测试替身。旧实例销毁后忽略迟到回调。更新按钮及共用 save 入口在未就绪时阻止写入，就绪后先 flush 再读取最新正文。保留失焦同步、取消、返回和未保存确认逻辑。聊天卡片继续使用现有工作流，不增加依赖编辑器的确认条件。
- [x] 重跑上述测试及 `pnpm --filter web test mermaid-host mermaid-preview`、依赖检查和生产构建。验证切换文档时旧加载晚到、只读转编辑、输入后立即保存、嵌套代码块失焦与面板收起重开。普通聊天无编辑器脚本及专属样式请求，两入口复用同一模块。提交 `perf(web): 延迟加载文档编辑器并保护保存时序`。

### Task 6：正文和推理共用按需加载的 Markdown 渲染器

**文件：** 在 `src/components/assistant-ui/elements/` 创建 `async-markdown-text.tsx`，修改 `assistant-message.aui.tsx`、`reasoning.aui.tsx` 和 `markdown-text.test.tsx`，修改 `src/components/ui/async-view.test.tsx` 补充并发断言。保留 `markdown-text.tsx` 内现有渲染插件及 KaTeX 样式。

**接口：** 用 Task 3 工厂在模块级导出 `AsyncMarkdownText: ComponentType`，通过 `import('./markdown-text')` 读取 MarkdownText。正文与推理复用相同实例和导入 Promise，无业务 props。

- [x] 扩展 ThreadHarness 测试。模拟正文、推理交错及等待期间更新，模块未解析时输入框仍可用，解析后展示最新版本。工厂测试用可控 loader 锁定同时挂载的请求数。

```tsx
render(
  <>
    <View />
    <View />
  </>,
)
await waitFor(() => expect(load).toHaveBeenCalledTimes(1))
```

- [x] 运行 `pnpm --filter web test markdown-text async-view` 并检查空白新对话构建请求，确认现有静态引入无法满足隔离要求。将共享工厂断言放入 Task 3 创建的 `src/components/ui/async-view.test.tsx`。
- [x] 替换两处静态引用，等待和失败仅占用当前消息内容区。所有可见消息同时复用模块，不缓存消息文本、不改变流式分块。保留 Mermaid 注入、语言包按需加载、虚拟列表测量和既有滚动策略。
- [x] 重跑定向测试、`pnpm --filter web test mermaid`、依赖检查和生产构建。浏览器核对游客和新对话没有消息渲染器请求，历史页多条消息只获取一次。对比长对话回看、推理展开、首条流式回复、公式、代码、Mermaid 和深浅主题。若历史首屏新增明显串行下载，在 `src/features/chat/runtime/conversation-runtime-slot.tsx` 仅针对非空 initialMessages 并行调用同一模块导出的 `preloadMarkdownText(): Promise<void>`，处理拒绝并复测，证实有效再保留。提交 `perf(web): 按消息需要加载 Markdown 渲染器`。

### Task 7：比较前后数据并作出停止决定

**文件：** 更新 `apps/web/ARCHITECTURE.md` 的入口、路由及 Markdown 加载说明和本计划的验收记录。本任务不调整业务时序。

**接口：** 沿用 Task 1 的环境和脚本，输出 `artifacts/web-startup/after/`。每场景报告成功数、冷/热中位数和 P90、JS gzip、真实传输量及耗时差。记录首开功能、异常、实机结论与剩余耗时来源。

- [x] 运行 `pnpm --filter web check:deps`、`pnpm --filter web typecheck`、`pnpm --filter web lint`、`pnpm --filter web test`、`node --test docker/selfhost/tests/proxy.test.mjs`、`pnpm --filter desktop test`，期望全部通过。审查 `git diff afcf748...HEAD` 的动态依赖、循环、失败恢复及生命周期。未执行项写明原因。
- [x] 运行 `pnpm --filter web build --manifest` 并先将 Web out 独立留存。用已配置的测试服务源 `VITE_BACKEND_BASE_URL` 运行 `pnpm --filter web build:desktop`，另存桌面 out。运行 `pnpm --filter desktop build:main`，使用独立临时 Electron 应用目录复制 package.json、dist 和桌面产物到对应 resources/web，在不设置 DESKTOP_RENDERER_URL 时用 `pnpm --filter desktop exec electron "$TEMP_DESKTOP_APP"` 启动。验证 app:// 的脚本、异步样式、字体、设置、聊天、文档和离线恢复。最后恢复 Web 构建输出。
- [x] 使用同一测试代理、相同限速与账号，执行 `STARTUP_LABEL=after pnpm --filter web exec node scripts/startup.browser.mjs`。核对 80 条结果及慢样本。分别比较冷、热缓存、首次打开低频功能和实际遇到等待的设备。出现分包串行、缓存失效或首次操作明显退化，回到对应任务范围修正后复测，不把这些问题交给第二阶段。
- [x] 在独立测试站点保留旧标签页和输入，更新到移除了旧分包的版本，再打开未访问的页面。验证 404、局部失败、保留输入和手动刷新恢复。另做临时断网再联网重试，验证确有新请求。检查聊天流不中断、登录带入草稿、快速换户、跨页生成、后台评估和编辑后立即保存。回退演练分别还原静态策略、成套还原 HTML 和哈希资源。
- [x] 填写记录。达到建议目标且实机无明显等待、功能通过时结束，体积略超只记录。数据矛盾或样本不足时复查，服务端或网络主导时单独说明。只有可复现等待且前端时序有可观改善空间时，给出预计节省时间、依据、风险和回退方式，由用户另行决定。**任何结论均不在本计划内启动第二阶段。**
- [x] 核对架构文档符合实际，仅提交脱敏记录和说明，提交 `docs(web): 记录首屏优化验收和停止决定`。

## 执行记录

### 第一阶段前后对比

单位为 ms，顺序为优化前 → 优化后。每个版本每行冷、热各 10 次。冷测只清浏览器资源缓存。热测正常重载，首页恢复重新访问首页以免测成会话直达。数字包含测试脚本等待可交互条件的时间，小幅变化不宜过度解读。

| 场景         | 冷中位数      | 冷 P90      | P90 降幅 | 热中位数      | 热 P90    | 成功数        |
| ------------ | ------------- | ----------- | -------- | ------------- | --------- | ------------- |
| 游客首页     | 4234 → 517.5  | 4265 → 533  | 87.5%    | 304 → 215.5   | 387 → 218 | 20/20 → 20/20 |
| 已登录新对话 | 4439 → 1482.5 | 4465 → 1537 | 65.6%    | 556 → 468     | 602 → 488 | 20/20 → 20/20 |
| 首页恢复     | 4481 → 1974   | 4491 → 2010 | 55.2%    | 578 → 572     | 588 → 615 | 20/20 → 20/20 |
| 指定会话直达 | 4574 → 1982.5 | 4628 → 1998 | 56.8%    | 671.5 → 584.5 | 674 → 620 | 20/20 → 20/20 |

入口 JS 从 4410 KB 降至 624 KB，CSS 从 296 KB 降至 176 KB。下表为可操作前累计数据，单位为十进制 KB。JS 按 URL 去重后本地 gzip，传输量为浏览器 Resource Timing 已完成请求的 transferSize 中位数，包括页面、样式、字体和接口。内存缓存命中的脚本计入代码预算。

| 场景     | JS gzip    | 冷传输      | 热传输    | 冷启动 FCP 中位数 (ms) | 冷启动脚本执行中位数 (ms) |
| -------- | ---------- | ----------- | --------- | ---------------------- | ------------------------- |
| 游客首页 | 1342 → 196 | 4709 → 235  | 0.6 → 0.6 | 4196 → 488             | 131 → 45                  |
| 新对话   | 1342 → 553 | 4740 → 646  | 2.5 → 2.5 | 4198 → 488             | 168 → 109                 |
| 首页恢复 | 1342 → 886 | 4742 → 1004 | 3.8 → 4.1 | 4010 → 386             | 69 → 70                   |
| 会话直达 | 1342 → 886 | 4742 → 1004 | 4.1 → 4.1 | 4188 → 488             | 206 → 164                 |

### 收益拆解与取舍

在同一代理仅替换 Caddy 配置、保持旧构建的对照组也完成 80/80 次。按上表场景顺序，冷启动 P90 为 1713、1843、1892、2016 ms。压缩贡献了大部分提速。如果外层代理已做压缩，不能将完整收益归于拆包。拆包后游客和新对话进一步节省 1180、306 ms，指定会话快 18 ms，首页恢复慢 118 ms。历史页仍要加载消息渲染器，代码分散为 26 个 JS 请求，部分串行。历史页比 800 KB 预算多约 86 KB。

直达时，身份请求开始时间中位数从约 4092 ms 提前至 384 ms，历史数据返回从 4437 ms 提前至 1172 ms。另测在运行时收到助手历史时预加载渲染器，首页恢复和直达的冷 P90 分别为 1990、2016 ms，相比按需加载一快一慢，未保留这项额外逻辑。

从新对话直接进入外观、复述和文档的首次等待分别从 17、180、197 ms 变为 282、283、808 ms。每项仅一次，未模拟鼠标悬停。文档主要增加了编辑器及专属样式的下载。已将编辑器与文档页面脚本并行加载，首次访问无效文档也可能产生这次下载。用户未进入文档时不为此付费。

### 验证与决定

- 前端版本 3ca042a。Web 124 个文件、1005 个测试，桌面 26 个测试，代理 2 个测试，统计脚本 2 个测试通过。类型、架构检查和两端生产构建通过。lint 有一条原有 session-provider.tsx Hook 依赖警告。Vite 仍提示存在超过 500 KB 的分包。
- Chromium 两种主题下验证 50 条消息滚动回看、数学、代码和 Mermaid。中断分包请求后局部重试成功。将本地测试代理切换至旧版整套资源，已开的新版标签页请求缺失分包得到 404，无不可变缓存，聊天草稿保留。手动刷新恢复旧版，随后恢复新版。独立 Electron 实例验证 app:// 离线恢复、聊天、外观、编辑器、样式和字体。
- 登录移交、换户、跨页生成、复述后台评估、编辑后立即保存等由自动测试覆盖。未在用户线上站点、真实账号或真实模型服务上测试。资源策略可单独回退 c86d43d，前端回退时须配对 HTML 和哈希资源。
- **第一阶段结束，未启动第二阶段。** 全部可交互 P90 在设计目标内。首页恢复热 P90 增加 27 ms，未见持续卡顿。当前数据不支持改造业务时序。若生产仍慢，优先对照实际压缩响应、会话接口耗时及分包瀑布，再由用户决定是否另行优化。

### 优化前基线

afcf748 在本机 macOS 的 Chromium 160.0.8195.19 上通过 Docker Caddy 测量。使用本地合成 API、一个会话和十条交替角色消息，四个独立上下文同时测量，固定限速同上。未测公网或真实后端。80/80 成功。入口 index-LUA99IHF.js 体积 4.41 MB，未压缩传输，含编辑器和消息渲染器，四个入口 gzip 均为 1,342,198 字节。游客、新对话、首页恢复、直达冷启动 P90 分别为 4265、4465、4491、4628 ms。首次进入外观、复述、文档分别为 17、180、197 ms（单次观察）。
