# Web 两层加载与空闲分批预加载实现计划

> **面向代理式工作者：** 使用 superpowers:executing-plans 在当前工作区逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 保持首屏可交互时间，在登录工作区空闲时分批准备剩余业务代码，缩短用户首次进入其他页面时的等待。

**架构：** 页面沿用现有动态导入，用户主动访问始终走原加载器。应用层维护一份固定清单和一个随工作区释放的队列，页面只报告可用状态。移除侧栏和历史位置驱动的预加载预测。

**技术栈：** pnpm 11.28.5、React 19、Vite 8、TanStack Router、Vitest、Playwright、Electron。沿用当前锁文件。

**规格：** [已确认设计](../specs/2026-12-22-web-idle-preload-design.md) · [上一阶段实测记录](2026-12-22-web-startup-performance.md#执行记录)

## 全局约束

- 从 `perf/web-startup@fc8ab04` 的当前工作区继续。按根目录 AGENTS.md 内联执行，不新建 worktree 或子代理。评审期间不提交。执行完整计划时每个 Task 单独提交，仅暂存该任务的文件和计划进度。命令从仓库根目录运行，文中 `src/` 与 `scripts/` 相对于 `apps/web/`。
- 遵守 [Web 项目规则](../../../apps/web/AGENTS.md) 和 [Web 架构](../../../apps/web/ARCHITECTURE.md)。按 L2 在现有依赖方向内实施。应用层组合功能，功能只向共享界面报告通用就绪信号，不反向引用 app。assistant-ui 仍仅直接依赖本模块、第三方、components/ui 和 lib/utils 的 cn。不改白名单、生成路由树或第三方源码。若需新增模块关系、调整状态归属等 L3 变更，另行确认。
- 只保留两层。当前目标立即加载，已登录且首个目标可用后才调度其余模块。所有业务模块同一策略。每批最多 **2 个后台加载器**，前台访问、浏览器资源请求和第三方内部依赖不计入这个数。禁止扫描构建目录生成下载列表、遍历语言包、主动绘图或初始化编辑器、采集音频、请求业务数据。
- 不改身份校验、会话选择、业务接口时序、后台任务、路由参数、设置位置存储和桌面相对路径。不加入第二阶段启动重构。模块 Promise 可跨账号复用，页面信号、进度与监听器必须随 Scope 释放。
- 在 Task 1 首次修改代码前，使用 `pnpm --filter web build --manifest` 生成 fc8ab04 基线，将 Web 的 out 目录及版本信息保存到 `artifacts/web-idle-preload/before/`。先写失败测试，运行并核实失败原因，再实现和复测。所有改变生产导入的任务追加运行 `pnpm --filter web check:deps` 和 `pnpm --filter web typecheck`，期望无新增循环、越界或类型错误。测试用户可见行为和请求，不用源码匹配充当验证。
- 实测使用隔离账号和同一测试代理，原始数据保存在忽略目录 `artifacts/web-idle-preload/`，只提交脱敏汇总。保留历史的 `artifacts/web-startup/`，不覆盖首轮数据。

## 审查重点

- 后台模块下载失败后首次点击，重新调用加载器。同一次前台请求也失败才显示局部重试（Task 1）。
- 详情页与编辑器在后台各算一项。用户直接打开详情时两者立即并行，业务请求只由实际页面发起（Task 2）。
- 用户在首屏恢复或重定向中切换页面，旧页面迟到的就绪信号不能启动队列。空会话、输入受限和虚拟历史需分别验证（Task 3）。
- 首批尚未结束就隐藏、断网、复核或切换账号，恢复后不能重复开批，旧工作区不能启动下一批（Task 4、5）。
- 空闲队列中途打开尚未轮到的页面，前台立即得到模块。队列结束后首次打开已准备的页面不再下载其业务 JS（Task 5、6）。

## 文件与交付顺序

| Task | 文件和职责                                                                                                                      |
| ---- | ------------------------------------------------------------------------------------------------------------------------------- |
| 1    | `src/components/ui/async-view.tsx` 及测试，分离后台失败和前台错误显示                                                           |
| 2    | `src/app/page-loaders.ts`、侧栏、外壳、工作区入口、文档路由、消息及 Mermaid 加载器，集中导出 18 项清单                          |
| 3    | 新增 `src/components/workspace/page-ready.ts`、聊天页就绪判断，接入知识库、设置与复述已有状态                                   |
| 4    | 新增 `src/app/workspace/idle-preload.ts` 及测试，独立控制批次、暂停和释放                                                       |
| 5    | 新增 `src/app/workspace/workspace-preload.tsx` 及测试，在 `src/app/providers/workspace-providers.tsx` 内连接页面与队列          |
| 6    | `scripts/startup.browser.mjs`、新增 `scripts/idle-preload.browser.mjs`、`apps/web/ARCHITECTURE.md` 与本计划，完成实测与回退说明 |

---

### Task 1：区分后台下载失败和前台加载失败

**文件：** 修改 `src/components/ui/async-view.tsx`、`src/components/ui/async-view.test.tsx`。

**接口：** 保留 `createAsyncView<P>(load, label)` 返回的 `View` 和 `preload(): Promise<void>`。preload 只准备代码并向调用方返回结果。View 渲染成功模块，只有前台参与的导入失败才展示可重试错误。

- [x] 覆盖纯后台拒绝、前台加入在途请求、两处同时渲染、卸载后结果晚到和点击重试。用受控 Promise 检查请求次数和局部输入保留。

```tsx
const load = vi
  .fn(async () => ({ default: Loaded }))
  .mockRejectedValueOnce(Error('offline'))
const { View, preload } = createAsyncView(load, 'test')
await expect(preload()).rejects.toThrow('offline')
render(<View name="current" />)
expect(await screen.findByLabelText('current')).toBeVisible()
expect(load).toHaveBeenCalledTimes(2)
```

- [x] 运行 `pnpm --filter web test async-view`，确认原实现将后台失败发布为 failed，首次挂载未重新请求。
- [x] 共享成功模块及在途 Promise，拒绝时释放在途引用。把前台错误展示放在消费该请求的视图内。挂载时复用在途请求，无请求则立即发起。一次前台失败后等待明确重试，禁止用 effect 自动循环。后台重试不能清除已显示的错误或刷新页面。保持已成功模块同步渲染、props 和 ref 透传。
- [x] 重跑定向测试及 `pnpm --filter web test workspace-gate markdown-editor markdown-text`。预期纯后台失败无 alert、无未处理拒绝。前台加入后失败出现一次可操作的恢复入口，重试成功不重建邻近输入。
- [x] 将已确认设计与本计划纳入首次提交。提交 `fix(web): 隔离后台预加载失败与页面重试`。

### Task 2：集中加载清单并移除导航预测

**文件：** 修改 `src/app/page-loaders.ts`、`page-loaders.test.ts`、`app-shell.tsx`、`app-sidebar.tsx`、`app-sidebar.test.tsx`、`workspace/workspace-gate.tsx`、`src/routes/knowledge/$documentId.tsx`、`src/components/assistant-ui/elements/async-markdown-text.tsx`、`src/components/markdown/mermaid/engine.ts` 及 `engine.test.ts`。新增 `src/components/markdown/mermaid/engine-preload.test.ts` 隔离第三方模块替身。文档路由集成测试放在 `src/app/app-shell.test.tsx`。

**接口：** 在 page-loaders 导出 `conversationList` 和 `getIdleLoaders(): ReadonlyArray<() => Promise<void>>`。复用既有 View 的 preload，消息入口补导出 `preloadMarkdownText()`。Mermaid 引擎导出 `preloadMermaid(): Promise<void>`，与 renderDiagram 共用同一个字面量动态导入。

- [x] 替换旧预测测试。验证悬停和聚焦不加载模块，点击及键盘导航、设置上次位置、游客外观仍工作。使用 spy 分别验证只准备详情、真正进入详情，以及 Mermaid 导入与绘制的区别。

```ts
await documentPage.preload()
expect(preloadEditor).not.toHaveBeenCalled()
expect(new Set(getIdleLoaders()).size).toBe(18)
await preloadMermaid()
expect(mermaid.initialize).not.toHaveBeenCalled()
expect(mermaid.render).not.toHaveBeenCalled()
```

- [x] 运行 `pnpm --filter web test page-loaders app-sidebar app-shell engine-preload`，确认缺少导出且原详情预加载会额外启动编辑器。
- [x] 把 AppShell 的会话列表异步定义移至 page-loaders，确保前后台使用同一个实例。固定顺序为聊天视图、会话列表、消息渲染器、知识库列表、详情、编辑器、复述概览、录音页、设置布局、八项 `Object.values(settingsPages)`、Mermaid 公共入口。测试对照各函数身份及顺序，不只断言总数。清单只引用函数，不在构造时调用。避免从游客入口静态引入重型实现。
- [x] 移除 `preloadPage(path, scope)`、侧栏 intent、onIntent 与历史目标预测。WorkspaceGate 保留现有已挂载和聊天目标条件，直接调用 `chatPage.preload()` 并处理拒绝。保留 `routes/settings/index.tsx` 的读取及 `route.tsx` 的写入。
- [x] 详情加载函数只导入页面。将 `preloadMarkdownEditor()` 放在实际文档路由的 effect 中，与详情 View 同一轮启动，不等待文档数据。Mermaid 只导入公共包，初始化、渲染、校验和原绘图任务队列保持原位。
- [x] 重跑上述测试和 `pnpm --filter web test settings-layout settings-route-storage guest-flow mermaid`。运行 `pnpm --filter web build --manifest`，核对首屏静态引用不含编辑器、消息渲染器和 Mermaid 引擎包。提交 `refactor(web): 集中异步模块并移除侧栏预加载预测`。

### Task 3：由实际页面报告首屏可用

**文件：**

- 新增 `src/components/workspace/page-ready.ts`、`page-ready.test.tsx` 和 `src/features/chat/pages/use-chat-page-ready.ts`。修改同目录 `chat-page.tsx`、`chat-page.test.tsx`，在 `src/components/assistant-ui/elements/virtual-message-list.tsx` 和 `src/components/ui/async-view.tsx` 标记最后一行和异步占位。
- 修改 `src/features/knowledge-base/{knowledge-page,document-page}.tsx`、`src/features/retelling/overview-page.tsx`、`src/app/retelling-session-route.tsx`，在对应页面的 `.test.tsx` 和 `src/app/app-shell.test.tsx` 验证。
- 修改 `src/features/settings/` 下的 `settings-ui.tsx`、`ai-services.tsx`、`models/model-settings.tsx`、`conversation-settings.tsx`、`workflow-settings.tsx`、`service-provider-settings.tsx`，在 `settings-ui.test.tsx`、`speech-settings.test.tsx` 覆盖共享路径。

**接口：** 导出 `PageReadyContext = createContext<(() => void) | null>(null)`、`usePageReady(ready: boolean): void`。聊天页使用 `useChatPageReady(root: RefObject<HTMLElement | null>, available: boolean, hasMessages: boolean): void`。缺少接收方时不启动观察。页面不接触资源清单或队列。

- [x] 先在页面测试中注入 spy。用可控帧和可见性测试替身，覆盖空会话、隐藏的旧会话、输入框禁用、骨架、虚拟列表末项仍在视口外、消息模块仍待加载、准备中卸载。模拟真实路由切换时，旧回调必须失效。

```tsx
const ready = vi.fn()
const tree = (ok: boolean) => (
  <PageReadyContext.Provider value={ready}>
    <Probe ready={ok} />
  </PageReadyContext.Provider>
)
const page = render(tree(false))
expect(ready).not.toHaveBeenCalled()
page.rerender(tree(true))
await waitFor(() => expect(ready).toHaveBeenCalledTimes(1))
```

- [x] 让 Probe 调用 usePageReady。运行 `pnpm --filter web test page-ready chat-page knowledge-page document-page overview-page settings-ui speech-settings app-shell`，确认缺少就绪入口和实际页面上报。
- [x] 就绪条件成立后在 effect 中通过下一次绘制机会报告，条件撤销、回调更换和卸载时取消。聊天页在当前内容容器内检查 `!pending`、运行时已挂载、非 hidden/inert、可用的消息输入框。空会话无需等消息。历史会话还需末行内容可见、骨架及末行异步占位消失。列表用 `data-last-message` 标记 `item.index === count - 1`，占位用 `data-async-pending`。用局部 MutationObserver 跟踪挂载和替换，以 IntersectionObserver 确认可见，首次检查覆盖已经渲染的情况。目标切换、报告成功或卸载时解除观察，不轮询、不读取消息正文。
- [x] 复用当前页面数据。知识库与概览等首批数据成功，空结果也可用。详情等当前文档匹配且 editorReady。录音页等当前 room.session 可用。设置页在 SettingsPage 增加 `ready?: boolean`，默认 true 供外观和账户使用，异步页传入表单数据可用条件。语音和搜索在 ServiceProviderSettings 的提前返回前按 settings 状态调用 hook。加载、错误、布局、重定向和隐藏内容均不能提前报告，所有 hook 保持无条件调用。
- [x] 重跑定向测试及 `pnpm --filter web test virtual-message-list settings-layout model-settings workflow-settings room-page`。确认状态从加载到成功才上报，失败后重试有效，无接收方时原交互不变。提交 `feat(web): 在目标页面可操作后报告首屏就绪`。

### Task 4：实现每批最多两项的空闲队列

**文件：** 新增 `src/app/workspace/idle-preload.ts` 和 `idle-preload.test.ts`。

**接口：** 导出 `createIdlePreloader(loaders: readonly (() => Promise<void>)[], signal: AbortSignal): { setEnabled(value: boolean): void; dispose(): void }`。初始未启用。仅管理本实例的游标、当前批次、待调度回调和浏览器监听器。

- [x] 模拟空闲回调和计时器，使用受控 Promise 让首项拒绝、第二项迟迟不完成。验证没有第三项启动，整批结束后必须再等一次空闲。

```ts
const a = Promise.withResolvers<void>()
const b = Promise.withResolvers<void>()
const third = vi.fn(async () => {})
const queue = createIdlePreloader(
  [() => a.promise, () => b.promise, third],
  signal,
)
queue.setEnabled(true)
runIdle()
a.reject(Error('offline'))
await Promise.resolve()
expect(third).not.toHaveBeenCalled()
b.resolve()
await vi.waitFor(() => expect(pendingIdleCount()).toBe(1))
expect(third).not.toHaveBeenCalled()
runIdle()
await vi.waitFor(() => expect(third).toHaveBeenCalledTimes(1))
```

- [x] 运行 `pnpm --filter web test idle-preload`，确认调度器不存在。补充空数组、同步抛错、奇数尾批、重复启用、无空闲预算、预先中止及运行中释放用例。
- [x] 用单一调度函数检查开关、可见性、在线状态、可选 `navigator.connection?.saveData`、中止状态、剩余项、在途批次与已有回调。优先 requestIdleCallback，预算为零重新排队，不强制超时启动。缺少该 API 时每批用 200 ms 定时器让出主线程。执行前再次检查，取至多两项，以 Promise 包装同步异常并用 Promise.allSettled 等待整批。失败不弹错、不重复入队，清单耗尽后停止并解绑监听。首次派发前和全部结算后分别写入 `performance.mark` 的 `web-idle-start`、`web-idle-end`，不携带身份或路径。测试确认中止后没有完成标记。
- [x] 监听 visibilitychange、online、offline 及可用的 connection.change。隐藏、离线、遮罩或节流时取消未执行回调，保留游标，恢复后重新申请空闲。abort 和 dispose 幂等清理，已发起导入允许结束，旧回调不得重启队列。测试操作系统缺少网络信息 API 时仍可工作。
- [x] 重跑定向测试，核对暂停恢复只产生一个待执行回调，全部结束或释放后不遗留计时器及监听器。提交 `feat(web): 增加可暂停的空闲分批预加载队列`。

### Task 5：接入已登录工作区并验证前台优先

**文件：** 新增 `src/app/workspace/workspace-preload.tsx`、`workspace-preload.test.tsx`。修改 `src/app/providers/workspace-providers.tsx`、`src/app/workspace/workspace-gate.test.tsx`、`src/app/app-shell.test.tsx`。

**接口：** 导出 `WorkspacePreload({ scope, masked, children }: { scope: Scope; masked: boolean; children: ReactNode }): ReactElement`。使用 PageReadyContext、getIdleLoaders() 和 createIdlePreloader(loaders, scope.signal)。浏览器环境条件由队列自身管理。

- [x] 用可控队列和真实 createAsyncView 做集成断言。覆盖游客、离线页、遮罩、登录恢复、首屏前切页、同一 Scope 复核、退出换户和 StrictMode 重挂载。模拟首批阻塞时访问末批模块，再访问正在预加载的模块。

```tsx
expect(nextPageLoad).not.toHaveBeenCalled()
render(<NextPage.View />)
await waitFor(() => expect(nextPageLoad).toHaveBeenCalledTimes(1))
await NextPage.preload()
expect(nextPageLoad).toHaveBeenCalledTimes(1)
```

- [x] 运行 `pnpm --filter web test workspace-preload workspace-gate app-shell`，确认缺少工作区接入。测试还应证明只准备模块时未挂载目标页面，未增加业务接口、录音和绘图调用。
- [x] 在 WorkspaceProviders 现有遮罩和作用域内包住 AppShell，覆盖独立录音路由。每个 Scope 在 effect 内创建一次队列，清理时 dispose。使用 TanStack Router 已提交位置及当前导航状态区分首个目标，导航未结束或遮罩期间不提供就绪回调。首屏前切页时使旧回调失效，当前目标可用后记住本 Scope 已就绪，撤去观察，不随每次导航重建队列或重挂载子树。
- [x] 已就绪且未遮罩时启用，复核遮罩时立即停发，恢复后延续游标。Scope 切换时清空旧就绪标记并校验回调归属，旧导入完成只可更新模块缓存。前台直接调用原加载器，不经过调度器。用两种先后顺序验证用户与队列共享同一请求。
- [x] 重跑定向测试及 `pnpm --filter web test idle-preload page-ready guest-flow desktop-offline async-view`。确认旧回调和已取消的空闲事件不能启动下载，草稿、设置位置、录音及聊天挂载状态维持原行为。提交 `perf(web): 首屏可用后在工作区空闲预加载剩余模块`。

### Task 6：复测首屏和首次切页，记录收益与成本

**文件：** 修改 `scripts/startup.browser.mjs`、`scripts/startup-metrics.mjs`、`scripts/startup-metrics.test.mjs`。新增 `scripts/idle-preload.browser.mjs`。更新 `apps/web/ARCHITECTURE.md` 和本计划的执行记录。

**接口：** 两个浏览器脚本共用 STARTUP_URL、STARTUP_STATE（隔离账号状态文件绝对路径）、STARTUP_THREAD、STARTUP_LAST_TEXT、STARTUP_DOCUMENT、STARTUP_LABEL（before 或 after）、STARTUP_RUNS（10）。增加 STARTUP_OUT_DIR 指定绝对输出根目录，按 label 分目录写入，未设置时原脚本仍用原目录。指标模块导出 `idlePhase(at, start, end)`，以毫秒时间戳划分用户导航时机，未出现的标记传 undefined。

- [x] 先写时间边界、未完成批次和缺失标记测试。对照版本没有队列，单列为 baseline，不伪造队列阶段。

```js
test('classifies the instant navigation starts', () => {
  assert.equal(idlePhase(10, undefined, undefined), 'before')
  assert.equal(idlePhase(20, 20, undefined), 'during')
  assert.equal(idlePhase(25, 20, 30), 'during')
  assert.equal(idlePhase(30, 20, 30), 'after')
})
```

- [x] 运行 `pnpm --filter web exec node --test scripts/startup-metrics.test.mjs`，确认 missing export。实现分类和独立输出，重跑测试，原中位数、最近秩 P90 与 URL 去重断言保持通过。
- [x] 运行 `pnpm --filter web lint`、`pnpm --filter web typecheck`、`pnpm --filter web test` 和 `pnpm --filter web build --manifest`。保存 out 到 `artifacts/web-idle-preload/after/`。核对 Vite manifest 和冷启动请求，识别静态引入、动态依赖、CSS 和第三方内部请求。保留两个版本的入口哈希。
- [x] 使用上轮本地合成接口、固定会话、文档和压缩代理，仅切换其静态资源目录。确认实际入口哈希匹配。固定 Chromium、下行 10 Mbps、上行 5 Mbps、RTT 80 ms、CPU 不降速。将 STARTUP_OUT_DIR 指向当前仓库的 `artifacts/web-idle-preload` 绝对路径。分别设置 STARTUP_LABEL=before 和 after，每版运行下列两条命令。

```bash
pnpm --filter web exec node scripts/startup.browser.mjs
pnpm --filter web exec node scripts/idle-preload.browser.mjs
```

- [x] 首屏沿用原可输入、目标末条消息可见等判据，四场景各冷、热 10 次，每版共 80 条。记录成功数、中位数、P90、首屏 JS 去重 gzip 和传输量。对照同轮基线计算差值。上一轮冷/热 P90 与建议上限如下，单位 ms。检查浏览器时间线，区分页面已可用与自动化脚本完成输入探测的时间。

| 场景         | 上一轮冷 / 热 | 建议上限冷 / 热 |
| ------------ | ------------: | --------------: |
| 游客首页     |     533 / 218 |     1500 / 1000 |
| 新对话       |    1537 / 488 |     2000 / 1000 |
| 首页恢复     |    2010 / 615 |     2500 / 1500 |
| 指定会话直达 |    1998 / 620 |     2500 / 1500 |

- [x] 在新增脚本中为每次首开建立独立登录上下文，从新对话进入外观、复述概览或文档，沿用原目标控件可见判据。对照版各测 10 次，改动版每个页面分别在首屏可用即导航、首批启动后导航、队列完成后导航，各测 10 次。以实际导航时刻相对 web-idle-start/end 分类。若自然空闲过早，单列受控延迟空闲回调的验证，不混入自然样本。用真实缓存，不启用 Playwright 请求拦截。记录失败、错过窗口及是否已经预热目标，分组报告中位数和 P90，不以单次观察替代。
- [x] 另开不导航的会话测量队列耗时，在首屏可用和队列完成时取 Resource Timing、PerformanceObserver 的 longtask 次数与最长耗时、CDP JSHeapUsedSize。用基线相同时长的增量作对照。核对后台无额外业务请求或权限申请，成功预热后访问无重复业务 JS 下载。另列语言包、图表、WASM 等按内容产生的请求。用独立功能用例模拟断网、隐藏、节流、换户及导入失败，确认恢复、前台重试、草稿保留和实际绘图。
- [x] 运行 `pnpm --filter desktop test`、`VITE_BACKEND_BASE_URL=http://127.0.0.1:18984 pnpm --filter web build:desktop`。复用上轮隔离桌面环境验证 app:// 下相对路径、离线页、动态导入、文档、录音入口及 Mermaid，随后恢复 Web 构建。环境缺失或失败项在报告中单列。
- [x] 更新架构文档的加载策略，补录对照表、环境、样本量、限制和结论。首屏超标或交互持续退化时先复测并检查争用，必要时撤掉 WorkspaceProviders 中的 WorkspacePreload 接入，保留分包与当前目标并行加载，再验证。第二阶段需另行决策。提交 `test(web): 验证空闲预加载的性能收益和资源成本`。

## 执行记录

### 结论

保留两层策略。首屏的冷、热 P90 均在原目标内。用户停留到预加载完成后首次打开文档少等 538 ms，打开外观少等 186.5 ms，复述概览少等 105 ms。队列刚开始时切页仍会争用带宽。若生产监控显示用户常在这一窗口切页或流量代价过高，可先撤掉 WorkspaceProviders 内的 WorkspacePreload，保留动态分包、当前目标并行加载与局部重试。本次未启动第二阶段。

### 对照方法

本机 macOS、Chromium 160.0.8195.19、Docker Caddy gzip 代理，固定下行 10 Mbps、上行 5 Mbps、RTT 80 ms，CPU 不降速。沿用本地合成接口、隔离账号、十条交替角色的会话和同一文档。只切换静态目录，已核对入口脚本 fc8ab04 的 `index-Di0dnUQd.js` 与本次的 `index-CwFMg_VD.js`。结果只适用于该环境，未测公网与生产后端。

两版各 80/80 次启动成功。每场景冷、热各 10 次，四场景并行，冷测清浏览器资源缓存，热测紧随冷测重载，首页恢复回到首页。输入探测确认可写入、下一帧值仍在，登录态还要求发送按钮可用，历史页要求末条消息可见。统计中位数和最近秩 P90。仅 10 次的微小变化不宜解读为稳定收益。

### 启动对照

表内方向为原策略 → 两层策略。热启动新对话 P90 增加 49 ms，中位数增加 80.5 ms，其余场景热 P90 变化不超过 14 ms。

| 场景         | 缓存 |     中位数 ms |      P90 ms | P90 变化 ms | 参考上限 ms |
| ------------ | ---- | ------------: | ----------: | ----------: | ----------: |
| 游客首页     | 冷   |     521 → 520 |   587 → 570 |         -17 |        1500 |
| 游客首页     | 热   |     212 → 219 |   219 → 222 |           3 |        1000 |
| 已登录新对话 | 冷   | 1464.5 → 1479 | 1559 → 1555 |          -4 |        2000 |
| 已登录新对话 | 热   |   434.5 → 515 |   508 → 557 |          49 |        1000 |
| 首页恢复     | 冷   | 1974.5 → 2002 | 2034 → 2026 |          -8 |        2500 |
| 首页恢复     | 热   |     572 → 593 |   634 → 622 |         -12 |        1500 |
| 指定会话直达 | 冷   | 1988 → 1933.5 | 2059 → 1988 |         -71 |        2500 |
| 指定会话直达 | 热   | 578.5 → 589.5 |   612 → 626 |          14 |        1500 |

以下为十进制 KB 中位数。JS 取浏览器已完成的脚本路径，对应本地构建按路径去重并 gzip。队列前一栏排除首次派发后开始的请求。原版无队列，统计到输入探测结束。传输量累计至探测结束，含接口、字体及其他资源。登录态下页面可用早于自动化输入探测完成，后台下载会计入后一口径。历史页队列前 JS 仍高于上一轮 800 KB 参考预算。

| 场景         | 冷启动队列前 JS | 冷启动输入探测结束时 JS |        冷传输 |    热传输 | 冷测时队列已启动 | 热测时队列已启动 |
| ------------ | --------------: | ----------------------: | ------------: | --------: | ---------------: | ---------------: |
| 游客首页     |   195.8 → 196.1 |           195.8 → 196.1 | 235.5 → 235.6 | 0.6 → 0.6 |             0/10 |             0/10 |
| 已登录新对话 |   552.8 → 555.3 |           552.8 → 676.2 | 646.3 → 785.3 | 1.8 → 2.5 |            10/10 |            10/10 |
| 首页恢复     |   885.7 → 888.1 |           885.7 → 902.7 | 1004 → 1044.4 | 4.1 → 4.1 |            10/10 |            10/10 |
| 指定会话直达 |   885.7 → 888.1 |           885.7 → 902.3 | 1004 → 1034.1 | 4.1 → 4.1 |            10/10 |            10/10 |

### 首次切页

每项为中位数 / P90，单位 ms。每个目标独立使用全新登录上下文，从新对话直接进入，三个目标并行测试，各组各测 10 次。原策略 30/30，两层策略 90/90，未错过时机。队列前在登录聊天输入框可用的首帧导航，队列中在首批启动约 140 ms 后导航，队列后在结束标记出现时导航，均未人为推迟空闲回调。计时至目标控件在页面可见，未使用请求拦截。

| 目标     |      原策略 |      队列前 |      队列中 |      队列后 | 完成后中位数变化 |
| -------- | ----------: | ----------: | ----------: | ----------: | ---------------: |
| 外观     | 207.5 / 214 | 206.5 / 210 |   271 / 288 |     21 / 23 |           -89.9% |
| 复述概览 | 219.5 / 226 |   222 / 228 | 310.5 / 311 | 114.5 / 126 |           -47.8% |
| 文档详情 | 668.5 / 676 |   669 / 673 |   735 / 745 | 130.5 / 133 |           -80.5% |

队列运行中这组目标均未预热完成，首开中位数比基线增加 63.5、91、66.5 ms。前台直接调用加载器，已经发出的后台下载仍会共享网络。此组只代表一个时间窗口。完成后 30 次均命中目标模块，未新增 JS 请求。文档和复述仍需业务数据。特定图表、语言或 WASM 仍由第三方按内容加载。

### 后台成本

另测两版各三个新对话，不切页，从聊天输入框可用起观察 6 秒，覆盖整段队列。首次派发至全部结算耗时 1690–1712 ms，中位数 1695 ms。每次新增 31 个 JS 和 3 个 CSS 请求，传输 1,039,751 字节，原策略同窗口为零。未见新增业务请求、图表类型包、语言包或 WASM 请求。两版均未记录到 50 ms 以上的主线程长任务。CDP 的 JS 已用堆增量中位数为 −1.29 MB → +6.44 MB，差约 7.73 MB，受垃圾回收影响，不能据此推算常驻内存。

### 实施与验证说明

- 首次试跑误匹配游客输入框，修正为已登录聊天容器后重测。Chromium 在重载时可能丢失响应体，出现过一轮采样中断。已改为根据 Resource Timing 匹配同一哈希构建的本地文件，两版启动完整重测。使用 STARTUP_OUT_DIR 时需将两版对应构建分别放在 `before/out` 和 `after/out`。
- 试构建发现直接从 engine 引入预加载函数会在游客入口求值 SVG 校验依赖。将公共导入单独放进 [load-mermaid.ts](../../../apps/web/src/components/markdown/mermaid/load-mermaid.ts)，真实渲染与预加载共用它。游客首屏 gzip 相比基线只增加 220 字节。已补充入口隔离测试。
- Web 全量 1020 项、统计脚本 4 项、桌面 26 项通过。依赖检查、类型检查、Web 和桌面生产构建通过。ESLint 零错误，原有 session-provider.tsx Hook 警告一处。Vite 仍提示部分分包超过 500 KB。已恢复 Web 构建并比对入口。
- Chromium 独立功能测试验证预加载失败后首次打开自动重新请求、草稿保留、节省流量和断网恢复。隐藏和换户由调度器及工作区集成测试覆盖。隔离 Electron 壳验证 app:// 离线恢复、历史消息、Mermaid 真实绘制、录音入口、外观、编辑器和字体。浏览器合成音频测试走通导入、录音至补讲，开发模式有 Vite 配置兼容和 React script 标签提示。
