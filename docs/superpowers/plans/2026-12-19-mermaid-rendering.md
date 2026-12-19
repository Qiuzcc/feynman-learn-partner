# Mermaid 图表渲染优化实现计划

> **面向代理式工作者**　使用 superpowers:executing-plans 在当前工作区 Inline Execution。审阅后再实施。每个 Task 一次独立提交，按复选框跟踪。执行结果见文末验收记录。

**目标**　回看已生成的图表不再等待固定防抖或重复计算，快速滚动冷图仍保持流畅，重启后按需复用历史结果。

**架构**　每个工作区持有独立运行时，同服务的所有账号共享已完成图表，先查内存，再按可见性查 IndexedDB，仅将未命中请求交给可取消的队列。对话 UI 通过已有插槽注入，知识文档保留 Crepe Portal，两者使用同一图表组件。

**技术栈**　React、TypeScript、Streamdown 2.8.1、@assistant-ui/react-streamdown 0.3.23、Mermaid 11.17.2、IndexedDB、Vitest、Testing Library、Playwright Chromium。

**规格**　[Mermaid 图表渲染优化设计与验收 A1–A6](../specs/2026-12-19-mermaid-rendering-design.md) · [基线和实验方法](<../../Mermaid 重渲染问题分析与优化.md>)

## 全局约束

- 仓库根目录运行命令。实施前读 `apps/web/AGENTS.md`、`apps/web/ARCHITECTURE.md`、本规格和问题记录。路径简写 `W = apps/web/src`、`M = apps/web/src/components/markdown/mermaid`、`U = apps/web/src/components/assistant-ui/elements`。不新建 worktree、不派发子代理、不改生成路由、后端或依赖白名单。
- 执行前先从完整计划读取 Task 8 步骤 1，采集同机基线，再改产品代码。每项先看到真实断言失败或缺少预期的新入口，后实现，跑绿目标测试、`pnpm --filter web typecheck` 和 `pnpm --filter web check:deps`。提交前只暂存本项列明的文件及计划勾选，核对 `git diff --cached --check` 和 `git diff --cached --stat`。首次实施前核对关联文档的跟踪状态，保留已有修改，勿混入其他改动。
- 直接使用 Mermaid。同一服务的所有账号复用图表，退出时保留两级缓存。工程选型沿用已有层次。assistant-ui 生产代码只依赖自身、第三方、components/ui 和 lib/utils 的 cn，不能导入 M、Scope 或其他功能。app 负责组装，features/chat 只注入插槽，lib/storage 不依赖组件。不授权新增白名单、替换 Markdown 引擎或修改第三方包。
- 16 MiB 内存、256 MiB 持久层，按字节 LRU 超限回收至 80%。两个实际主题共享上限，禁止预生成未用主题。Scope 终止即停写，退出保留已完成的图表，关闭保留持久缓存。聊天上下各预留 `overscan × 预估消息高度`（当前 960 px），文档上下各预留 300 px。150 ms 停滚兜底、500 ms 空闲超时、引擎并发 1、编辑防抖 250 ms。禁止将固定 300 ms 等待带回命中路径。
- 下列类型由 `M/cache.ts` 导出。`Theme = 'light' | 'dark'`，`Request = { source: string; theme: Theme }`，`Diagram = { svg: string; width: number; height: number }`。`Scope` 从 `W/lib/workspace.ts` 导入，仅应用和共享图表侧使用。测试以行为和数据为准，不锁定 CSS 类名、内部节点数量、图标或像素截图。

## 审查重点

1. 流式补全围栏、同一消息多个图和推理片段同时出现时，只提交真正完整的图，不破坏普通代码高亮。Task 6。
2. 快速滚过后立刻折返、两个容器共享请求又只卸载其中一个时，取消仅影响离开的消费者。Task 4、5、8。
3. 系统主题反复切换或文档编辑时旧图迟到，不能覆盖新结果、错误导出或弄脏草稿。Task 4、5、7。
4. 同一服务换用户或跨窗口退出后，已有图表仍可复用，旧任务不能写回或删除缓存，不同服务仍隔离。Task 2、3、4。
5. 磁盘满、升级阻塞、缓存被篡改或同图同时全屏时，应用仍可交互，导出安全且资源最终释放。Task 1、2、5、8。

## 文件与任务顺序

| 任务 | 主要文件和职责                                                                                                                                                      | 依赖         |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| 1    | `M/cache.ts`、`M/svg.ts` 管理内存、键和净化结果                                                                                                                     | 无           |
| 2    | `W/lib/storage/mermaid-store.ts` 管理真实 IndexedDB，`apps/web/scripts/mermaid-store.browser.mjs` 验证事务                                                          | 1 的数据契约 |
| 3    | `W/features/auth/session.ts`、`session-provider.tsx` 与 `W/app/providers/app-providers.tsx` 移除图表退出回调，保留工作区取消机制                                    | 2            |
| 4    | `M/engine.ts`、`M/runtime.ts`、`M/visibility.ts` 完成引擎、合并、调度和取消                                                                                         | 1、2         |
| 5    | `M/provider.tsx`、`M/context.ts`、`M/block.tsx`、`M/viewer.tsx`、`M/export.ts` 与 `W/app/providers/workspace-providers.tsx` 提供工作区运行时和操作                  | 3、4         |
| 6    | `U/thread-components-context.ts`、`U/markdown-text.tsx`、`U/virtual-message-list.tsx`、`U/diagram-scroll.ts` 和 `W/features/chat/components/assistant.tsx` 适配聊天 | 5            |
| 7    | `W/components/markdown/mermaid-preview.tsx`、`markdown-editor.css`、`W/globals.css` 迁移文档和移除旧插件                                                            | 5、6         |
| 8    | `apps/web/ARCHITECTURE.md` 与本计划中的验收记录，覆盖跨入口、浏览器及桌面                                                                                           | 1–7          |

新增依赖只在相关任务修改 `apps/web/package.json` 与 `pnpm-lock.yaml`。以下测试与对应生产文件同目录，浏览器脚本单列。Task 1–4 的中间产物不改变现有两处 UI，Task 6、7 依次切换。

### Task 1：定义缓存键、内存 LRU 与安全 SVG

**文件**　新增 `M/cache.ts`、`M/svg.ts`、`M/cache.test.ts`、`M/svg.test.ts`。修改 `apps/web/package.json`、`pnpm-lock.yaml`。

**接口**　`memoryKey(origin: string, input: Request): string`、`persistentKey(input: Request): Promise<string | null>`、`createMemoryCache(limit?: number)` 返回 `get(key: string): Diagram | undefined`、`set(key: string, value: Diagram): void`、`remove(key: string): void`、`clear(): void`。`validateSvg(raw: string): Diagram | null` 是生成与持久层读取共用的入口。

- [x] **1. 先写键与缓存测试。** 测试名 `separates themes and preserves whitespace`、`evicts by bytes and refreshes recency`、`rejects active SVG and keeps local markers`。用独立 TextEncoder 计算含中文键和 SVG 的字节数，验证覆盖扣旧、get 提升、超限降至 80%、超大项不驱逐其他条目。断言示例使用已构造的浅色请求和独立恶意样本。

```ts
expect(memoryKey(origin, light)).not.toBe(
  memoryKey(origin, { ...light, theme: 'dark' }),
)
const diskKey = await persistentKey(light)
expect(diskKey).toBeTruthy()
expect(diskKey).not.toContain(light.source)
expect(validateSvg('<svg onload="alert(1)"><script/></svg>')).toBeNull()
```

- [x] **2. 运行** `pnpm --filter web test mermaid/cache mermaid/svg`，确认新入口缺失导致失败。
- [x] **3. 实现内存与摘要。** 使用有序 Map，命中移到末尾。仅规范换行，适配器补入的末尾换行在入口处理。将精确引擎版本 `11.17.2`、配置版本 `1` 和主题与源码组成无歧义元组。内存键额外包含服务 origin，在同一页面共享一个 LRU，磁盘键用 Web Crypto 对源码做 SHA-256 后与版本和主题组合，异常回 null。持久层用调用者提供的服务 origin 区分来源。加入版本变化、摘要不可用和内容相同跨入口的断言。
- [x] **4. 实现净化。** 运行 `pnpm --filter web add --save-exact dompurify@3.5.1`，直接声明锁文件中已有版本。解析独立 SVG 文档，拒绝非 SVG、解析失败、事件、脚本、foreignObject、外链、动画及危险样式。限制为图内引用，按允许的绘图样式重建 CSS，不能仅靠字符串替换。用有合法尺寸的恶意样本分别覆盖 CSS 导入、外链和事件，再用真实箭头、渐变、中文与 viewBox 验证正常图。由 viewBox 或有限正尺寸得到宽高，拒绝无效值。确保验证后结果可再次验证。
- [x] **5. 验证并提交。** 重跑步骤 2，所有样本通过，依赖差异仅含预期版本。按全局约束检查后执行 `git commit -m "feat(web): 定义 Mermaid 缓存键与安全图像边界"`。

### Task 2：实现有界的 IndexedDB 缓存

**文件**　新增 `W/lib/storage/mermaid-store.ts`、`W/lib/storage/mermaid-store.test.ts`、`apps/web/scripts/mermaid-store.browser.mjs`。修改 `apps/web/package.json`、`pnpm-lock.yaml`。

**接口**　存储层声明 `StoredDiagram = { svg: string; width: number; height: number }`。调用 `openMermaidStore(origin: string, signal: AbortSignal, limit?: number)` 获取 `read`、`write`、`remove`、`close`。存储层无需接收账号或感知登录状态。

- [x] **1. 编写存储测试。** 用 Playwright Chromium 在同一浏览器上下文中打开多页。模拟首次安装和从 v1 升级，校验同服务不同工作区读到同一结果，换服务不命中。中止原工作区后，原记录仍在，旧实例不再写入。
- [x] **2. 运行** `pnpm --filter web exec node scripts/mermaid-store.browser.mjs` 和 `pnpm --filter web test mermaid-store`，验证关闭重开、存储不可用、升级阻塞和迟到连接。
- [x] **3. 建库。** 使用 `feynman-mermaid` v2。首次升级重建图表缓存，移除 v1 账号索引、旧主键及退出清理代次。entries 主键为 `[origin, key]`，按 access 建索引，meta 只维护全库总字节。取消信号中止未完成事务，关闭连接不删记录。
- [x] **4. 实现容量管理。** 在同一事务内更新记录和总字节数。覆盖扣旧，读取更新访问时间。超过 256 MiB 从最旧开始回收至 80% 以内，单项超过上限不写。配额错误先回收再重试一次，失败降级。以小额度验证共享预算和淘汰顺序。

### Task 3：退出和换账号时保留图表

**文件**　核对 `W/features/auth/session.ts`、`session-provider.tsx`、`session.test.ts`、`W/app/providers/app-providers.tsx` 及 `M/runtime.test.ts`。

- [x] **1. 分离已完成结果和在途请求。** 用两个同服务不同账号的 Scope 验证第一位用户退出后第二位直接命中 L1，并验证不同服务、源码和主题不命中。旧工作区的迟到回调不得修改共享结果。
- [x] **2. 移除退出清理链路。** 删除认证与应用层的图表清理回调，保留 Session 已有的退出、跨窗口通知和 Scope 失效机制。注销不访问图表存储，不清空 L1 或 L2。
- [x] **3. 验证。** 运行 `pnpm --filter web test features/auth/session mermaid` 和 Task 2 的浏览器脚本。覆盖退出时旧工作区失效、同服务跨账号命中、不同服务隔离和关闭重开。

### Task 4：实现去重、优先级与滚动保护

**文件**　新增 `M/engine.ts`、`M/runtime.ts`、`M/visibility.ts` 和同名 `.test.ts` 文件。修改 `apps/web/package.json`、`pnpm-lock.yaml`。

**接口**　`renderDiagram(input: Request): Promise<Diagram>`。`Demand = 'none' | 'near' | 'visible' | 'active'`。`watchVisibility(target: HTMLElement, notify: (zone: 'none' | 'near' | 'visible', scrolling: boolean) => void, overscanPx?: number): () => void`。`createDiagramRuntime(scope: Scope)` 返回 `peek(input: Request): Diagram | undefined`、`subscribe(input: Request, notify: (result: Diagram | Error) => void)`、`invalidate(input: Request): void` 和 `dispose(): void`。每个订阅提供 `update(demand: Demand, scrolling: boolean): void` 与 `release(): void`。使用 Task 1 键、内存和净化入口及 Task 2 的 openMermaidStore，读回一律重新验证。

- [x] **1. 先写可控时钟与延迟 Promise 测试。** `skips idle and engine on hit` 验证内存命中不查盘，磁盘命中不加载引擎。`drops passing charts and promotes visible work` 检查冷图滚动时不启动、离开取消、折返重入、主动操作提升、附近空闲超时后仍复查。`keeps a second subscriber alive` 与 `ignores stale completions` 涵盖同键双订阅、旧结果、StrictMode 重新挂载、异常重试和身份失效。

```ts
first.release()
second.update('visible', false)
await vi.waitFor(() => expect(renderDiagram).toHaveBeenCalledTimes(1))
expect(firstNotify).not.toHaveBeenCalled()
```

- [x] **2. 运行** `pnpm --filter web test mermaid/runtime mermaid/engine mermaid/visibility`，确认缺少实现。另写两个独立 Scope 同时切换主题的测试，记录初始化与 render 顺序和最大并发。
- [x] **3. 实现引擎。** `pnpm --filter web add --save-exact mermaid@11.17.2`，暂留旧插件。仅在实际执行时 `import('mermaid')`。每个任务在全页串行执行范围内设置 default 或 dark、strict、startOnLoad=false、suppressErrorRendering=true、根级 htmlLabels=false，锁住安全配置。每次用新 ID，调用 validateSvg，失败抛出可重试错误。页面共享串行执行权与有界的 L1，不共享工作区订阅。任务之间让出主线程，拒绝后继续下一项，验证同一时间至多一个引擎调用。
- [x] **4. 实现调度。** 每个 Scope 一个在途 Map，磁盘连接仅传服务来源和取消信号。订阅先 peek，远处无操作，near 及以上才算摘要并合并查盘。invalidate 移除内存和磁盘中的同键结果并废弃旧代次。损坏条目删除后按未命中处理。按有效订阅取最高可执行优先级，active > visible > near，普通滚动阻止新计算。near 先申请空闲回调，不能占住执行位，无该 API 时用可取消定时任务。执行前与每次异步返回复查 signal、代次和订阅。先回填 L1 并通知，再异步写 L2。释放最后一个订阅时取消排队、清理回调，已运行同键仍去重，零消费者的结果丢弃。
- [x] **5. 实现容器感知。** 可见观察器不扩展范围，附近观察器只向上下扩展。优先用列表传入的估算距离，未传时默认 300 px。选择最近滚动祖先或窗口，临近区域用 500 ms 空闲超时。按滚动容器共享监听器，最后一个观察者释放后解绑。优先使用 scrollend，缺失时以最后一次 scroll 后 150 ms 判停。无 IntersectionObserver 时确保仍可显示。验证两个容器互不阻塞，149 ms 仍在滚动，第 150 ms 恢复。
- [x] **6. 验证并提交。** 重跑步骤 2 和 Task 1 测试。确认等待中的 idle 不阻塞主动图，渲染异常不缓存，主题反复切换不乱序，导入依赖没有第二份引擎。全局检查后执行 `git commit -m "feat(web): 按可见性调度并复用 Mermaid 渲染任务"`。

### Task 5：接入工作区运行时，完成查看、复制和导出

**文件**　新增 `M/context.ts`、`M/provider.tsx`、`M/block.tsx`、`M/viewer.tsx`、`M/export.ts`、`M/block.test.tsx`、`M/viewer.test.tsx`、`M/export.test.ts`。修改 `W/app/providers/workspace-providers.tsx`。

**接口**　`MermaidProvider({ scope, children }: { scope: Scope; children: ReactNode })`，`MermaidBlock({ source, complete, scrolling, overscanPx }: { source: string; complete: boolean; scrolling?: boolean; overscanPx?: number })`，`DiagramViewer({ source, diagram, onActivate }: { source: string; diagram?: Diagram; onActivate: () => void })`，`downloadDiagram(format: 'mmd' | 'svg' | 'png', source: string, diagram?: Diagram): Promise<void>`。使用 `createDiagramRuntime(scope)` 的 peek、subscribe、dispose 和 `watchVisibility(target, notify)`，不导入 chat。

- [x] **1. 编写组件与导出测试。** `reuses the same scope across remounts` 同时挂两块、卸载重挂并模拟刷新。`only renders the resolved theme on demand` 覆盖未解析、跟随系统、空闲、浅深浅和乱序返回。`keeps inline wheel native and releases overlays` 验证焦点、Esc、遮罩恢复、卸载和 URL 释放。`exports displayed bytes without rerender` 检查 MMD 原文、SVG 内容、PNG 类型和尺寸，失败可恢复。

```ts
expect(screen.getByRole('img')).toBeVisible()
expect(screen.queryByRole('status')).toBeNull()
expect(renderDiagram).toHaveBeenCalledTimes(1)
```

- [x] **2. 运行** `pnpm --filter web test mermaid/block mermaid/viewer mermaid/export`，确认新入口缺失。对下载与全屏场景先记录基线调用数，操作后断言增量为零。
- [x] **3. 挂载运行时。** MermaidProvider 放在 WorkspaceScopeProvider 内、ConversationsProvider 外。按 Scope 身份创建，不能跟随 threadId、主题或 masked 重建。构造阶段不注册外部监听，effect 清理可应对 StrictMode 重挂。遮罩时暂停新需求、关闭 Dialog 和菜单，保留内联尺寸。失效或卸载 dispose，仅释放工作区资源，保留页面 L1 与磁盘结果。测试使用真实 Provider 和可控 Scope。
- [x] **4. 实现块。** 从 next-themes 读取 resolvedTheme。同步 peek 决定首轮展示，按键注册订阅，结合视口与滚动状态更新需求，有显式 scrolling 时优先采用它。源码、主题、身份变化时在渲染阶段防止串图。仅同源码主题切换允许保留带原背景的旧图，暂禁旧图导出。未闭合不订阅，失败清理在途项后可重试。仅首次未命中保留稳定占位，以缓存宽高设置比例并限制最大尺寸。损坏图片解码失败通过 runtime.invalidate 剔除对应条目、至多自动重试一次，避免无限循环。
- [x] **5. 实现查看器与下载。** 复用 `W/components/ui/dialog.tsx`。工具栏提供复制、下载和放大。图像以各自 Blob URL 装载，内联滚轮不 preventDefault，支持拖动。内联和弹窗左下角均纵向排列放大、缩小和适应窗口按钮，单独留出控件空间。弹窗支持滚轮缩放与 Esc 返回。主动请求提升为 active。SVG 只用已净化内容，PNG 在图像解码后按真实比例绘制到有像素上限的 canvas，再用 toBlob 导出，MMD 和复制直接用源码。释放对象 URL、指针捕获和全局监听。检查窄屏、复制拒绝、下载异常与同图双实例。
- [x] **6. 验证并提交。** 重跑步骤 2 和运行时测试，确保热命中首次同步查询可找到图片，无空闲主题任务、无额外引擎调用。全局检查后执行 `git commit -m "feat(web): 提供工作区共享的 Mermaid 查看与导出组件"`。

### Task 6：通过对话插槽接管完整的 Mermaid 围栏

**文件**　修改 `U/thread-components-context.ts`、`U/markdown-text.tsx`、`U/virtual-message-list.tsx`、`U/markdown-text.test.tsx`、`U/virtual-message-list.test.ts` 和 `W/features/chat/components/assistant.tsx`。新增 `U/diagram-scroll.ts`、`W/features/chat/components/assistant.mermaid.test.tsx`。复用 `U/test/thread-harness.tsx` 现有 components 参数。

**接口**　`ThreadComponents` 增加 `Mermaid?: ComponentType<{ source: string; complete: boolean; scrolling?: boolean; overscanPx?: number }>`。`DiagramScrollContext = createContext<{ scrolling: boolean; overscanPx: number } | undefined>(undefined)` 定义在 U 内。上层的 Assistant 提供 `Mermaid: MermaidBlock`。测试用插槽桩验证 UI 契约，功能集成测试注入 Task 5 的真实 Provider 与组件。

- [x] **1. 先写流式与回归测试。** `waits for the real closing fence` 从原始消息逐段喂入两种围栏、四反引号内含三反引号、两个同源块、未闭合后中止、只有闭合符变化、推理块与随后正文。`preserves the default renderer for other code` 覆盖无插槽、内联、普通语言、未知语言、复制与 Shiki。现有 MarkdownText 测试对内联 SVG 结构和英文错误文案的断言改为用户可观察行为，保留错误仅影响单块、CJK、公式、GFM、原生滚轮和代码高亮的覆盖。

```ts
expect(renderDiagram).not.toHaveBeenCalled() // 原始围栏仍未闭合
// 送入真实闭合行，再追加普通正文
await waitFor(() => expect(renderDiagram).toHaveBeenCalledTimes(1))
```

- [x] **2. 运行** `pnpm --filter web test markdown-text virtual-message-list assistant.mermaid`，确认未注入时插槽没有收到闭合事件，现有普通代码用例构成对照。不能仅使用静态消息或对 Streamdown 整体 mock。
- [x] **3. 接通插槽。** 在 VirtualMessageList 为消息子树传递 `virtualizer.isScrolling` 和按 `6 × 160 px` 估算的单侧观察距离。与虚拟列表复用同一组配置，避免随单条消息测量值重建观察器。不改 overscan、测量或历史分页。只在 Mermaid 子组件读取滚动上下文。由 Assistant 的现有 components useMemo 注入稳定组件。U 内不引用 M。正文与推理原有 MarkdownText 入口均走同一适配。移除聊天端旧插件与只针对旧 DOM 的 wheel 拦截，不触碰其他插件。
- [x] **4. 只接管 Mermaid。** 在 markdown-text.tsx 用模块级稳定的 components.code，检查 data-block、语言和文本子节点，除 Mermaid 外一律交回 streamdown 的 defaultComponents.code。保留 defer、streaming、主题和安全处理。显式传 `parseMarkdownIntoBlocksFn={parseMarkdownIntoBlocks}` 避开适配层预修复，并用 `useIsCodeFenceIncomplete()` 读取块状态。测试必须证明自动补齐不能触发计算。若流结束时钩子无法区分未闭合，使用消息原文最后一个分块的开闭围栏信息校验该尾块，不能按源码字符串全局匹配、影响前面的同源块或对所有正文禁用修复。终止且未闭合时只展示源码提示。
- [x] **5. 验证并提交。** 重跑步骤 2 和 `pnpm --filter web test assistant.slash chat-runtime-integration`。验证真实组件复制、无默认防抖、滚动中冷图不执行、热图可显示，普通代码工具栏和行内样式保持。全局检查后执行 `git commit -m "feat(chat): 通过消息插槽复用 Mermaid 图表并识别流式围栏"`。

### Task 7：迁移知识文档并移除旧插件

**文件**　修改 `W/components/markdown/mermaid-preview.tsx`、`mermaid-preview.test.tsx`、`markdown-editor.integration.test.tsx`、`markdown-editor.css`，以及 `W/globals.css`、`apps/web/package.json` 和 `pnpm-lock.yaml`。沿用 `mermaid-host.ts` 的挂载与 `markdown-editor.tsx` 的 Portal。

**接口**　保留 `MermaidPreview({ source, editing }: { source: string; editing: boolean })`，直接渲染 `MermaidBlock`，传原始 source 和 `complete={true}`，滚动状态由实际文档容器提供。保留 MarkdownEditor 的 defaultValue、readOnly、onChange 等调用约定。

- [x] **1. 编写真实编辑器回归。** `shares the chat cache without dirtying the document` 在同一 Provider 下从对话切到同源文档，检查引擎调用与 onChange。`flushes only the final edit` 和 `isolates two simultaneous previews` 覆盖编辑中 249/250 ms、直接结束编辑、立即保存、撤销、只读切换、反引号与 HTML 原文、语言切换、空块、遮罩关闭全屏。将原先 mock Streamdown 拼围栏的测试改为直接检查交付给图表块的源码。真实 Crepe 测试从宿主 SVG 节点切换为图像和导出内容断言，保留对真实引擎生成内容的验证。

```ts
expect(onChange).not.toHaveBeenCalled()
expect(renderDiagram).toHaveBeenCalledTimes(1) // 对话与只读文档共用结果
expect(wheel.defaultPrevented).toBe(false)
```

- [x] **2. 运行** `pnpm --filter web test markdown-editor mermaid-host mermaid-preview document-editor`，确认旧预览不能复用新缓存。
- [x] **3. 替换预览。** 只保留每块 250 ms 编辑防抖、空态及完成时立即传入最新原文。删除静态 Streamdown、二次围栏、key 强制重挂与旧 wheel 捕获。以共享组件自有的 data 属性替换 CSS 中 mermaid-block、mermaid-block-actions 和首子节点选择器。保持 21rem 窄块工具栏规则、只读隐藏原生工具和单份复制按钮。不写回编辑器内容，不在主题切换时重新创建编辑器。
- [x] **4. 清理依赖。** `pnpm --filter web remove @streamdown/mermaid`，移除 globals.css 中对应 @source。运行 `rg -n '@streamdown/mermaid|data-streamdown=.mermaid' apps/web/src apps/web/package.json`，预期没有旧插件引用。`pnpm --filter web why mermaid` 确认直接引擎为 11.17.2，不误删 Streamdown 或其他插件，检查锁文件中可选 peer 的变化。
- [x] **5. 验证并提交。** 重跑步骤 2、Task 6 目标测试和全局检查，确认两个文档入口与对话均可展示、编辑后立即保存包含最后一次输入。执行 `git commit -m "refactor(web): 知识文档复用图表缓存并移除旧插件"`。

### Task 8：验证真实回看与滚动表现，更新架构记录

以下按验收目标勾选，实际使用的测试入口、测量方法与未覆盖项见文末。

**文件**　修改 `apps/web/ARCHITECTURE.md` 和 `docs/superpowers/plans/2026-12-19-mermaid-rendering.md` 的验收记录。另修复验收发现的 SVG 文字误判和窄屏控件遮挡，补充引擎及 SVG 回归测试。基线和最终测试使用相同合成消息、视口、字号、主题和设备，不提交临时插桩或用户会话内容。

**接口**　复用 Task 2 的浏览器脚本和 Task 4 的 `renderDiagram(input: Request): Promise<Diagram>` 观察点。原版观测插件调用底层 render，改造版观测引擎真正执行处。记录实际引擎次数、首个及全部图像就绪时间、帧间隔和首条可见消息的位置。验证范围 A1–A6。

- [x] **1. 在 Task 1 之前采集对照。** 先运行 `pnpm --filter web build` 和 `pnpm --filter web start` 启动生产基线，浏览器用模拟接口提供带 24 张 10 节点和 24 张 31 节点图的两份长会话，含一条五图消息、无图消息及相同源码文档。通过临时计数或 DevTools 断点观察实际引擎调用。记录版本、设备与测试数据生成方式。正式测量移除会暂停执行的断点，以非暂停计数器配合 performance.now 计时，原版以 SVG 插入并完成布局、新版以图片解码且布局就绪为终点，另用录屏核对首个可见帧。先复现切回会话、滚远再返回仍有重复调用。若未复现，检查是否确实卸载或已存在其他缓存。另按问题记录第 5 节的固定高度条件保留可比较的独立实验，不混用两种页面数据。
- [x] **2. 验证 A1、A3、A4。** 两端分别测首次、切会话、滚动返回、同源文档、确认 IndexedDB 事务完成后刷新和关闭重开、浅深浅及跟随系统、退出换用户、额度拒绝和损坏记录。计数断言为持久命中、热命中及回切已缓存主题各新增 0 次引擎调用。首次未使用主题为 0，实际切换才生成。截图或录屏核查占位、遮罩、主题回填和首条可见消息锚点，分开记录读盘和冷启动时间。
- [x] **3. 验证 A2、A6。** 正式构建与同机基线重复相同滚动轨迹，冷、热分组各至少 3 次。程序化快速扫过整个列表约 1.5 秒，停留 850 ms 后继续观察至最终图就绪。分别列出每组引擎次数、超过 33.5 ms 的帧间隔数、停滚到可见图就绪的时间。热图不得重新计算，冷图不得执行已取消任务，静止请求不固定等 300 ms。与同机原版对比长帧中位数和滚动锚点，若长帧增加、白屏、滚动跳变或最终图饥饿，回到 Task 4–6 修复再测。独立实验中的 2 次和 17.4 ms 不能作为真实应用的硬阈值。每次回看及滚动对照分别检查以下断言。

```js
assert.equal(warm.engineCallsAfter - warm.engineCallsBefore, 0)
assert.equal(cold.executedAfterCancellation, 0)
assert.equal(cold.finalVisibleReady, true)
assert.ok(candidate.medianLongGaps <= baseline.medianLongGaps)
```

- [x] **4. 验证 A5、A6。** 在浏览器及 Electron 应用窗口检查真实中文流程图、时序图、树形图、长文本、重复图、窄屏与三档字号，核对标签、样式、箭头、焦点与拖动。打开导出的 SVG、PNG、MMD 核对内容及清晰度。用无害的外部资源标记验证拒绝加载，检查控制台和网络。测试推理、正文、中止、纠错、全屏 Esc、遮罩、编辑、保存与重开，不得把对桌面前端构建的浏览器测试写成实际 Electron 验收。
- [x] **5. 全量验证。** 依次执行 `pnpm --filter web exec node scripts/mermaid-store.browser.mjs`、`pnpm --filter web check:deps`、`pnpm --filter web typecheck`、`pnpm --filter web lint`、`pnpm --filter web test`、`pnpm --filter web build`、`pnpm --filter web build:desktop`。全部退出 0，无新增依赖越界或警告。两种构建共用 out，先验证 Web 产物再构建桌面端。桌面实际交互使用 `pnpm dev:desktop`，先停止占用 3000 端口的 Web 实例。检查未改动路由生成文件、旧插件已移除、热启动命中无需执行引擎模块。
- [x] **6. 记录并提交。** 更新 Web 架构中的 Markdown、依赖方向、清理时机和排查入口。在本任务下追加 A1–A6 实测表，每行写明环境、前后数值、验证结论与未覆盖项。没有运行的检查不能标为通过。核对差异后执行 `git commit -m "docs(web): 记录 Mermaid 缓存架构与滚动验收结果"`。

## 执行与验收记录

以下性能数据来自初版验收，跨账号共享调整不改变图表生成与滚动调度策略。

### 测量方法

2026-12-19，同一台 macOS 15.7.4 arm64 设备，Playwright Chromium 160.0.8195.19，1280 × 900，浅色、默认字号。比较 `8bc8f7d` 与本分支的 Web 生产构建。临时本地服务托管静态产物并模拟接口，使用应用的实际路由、消息虚拟列表、Streamdown、编辑器和 Mermaid。每份会话有 24 轮问答，每条回复一张带不同中文标签的 10 或 31 节点二叉树流程图。每组使用三个独立浏览器上下文，每次先冷滚动，切到无图会话再切回，最后热滚动。下表为三次中位数，箭头左侧为原版，右侧为本次实现。

- 在原版插件和新版引擎调用点分别计数，不暂停执行。切回从设置路由开始计时，逐帧检查已挂载图表，原版读取 SVG 布局，新版等待 img 解码。记录首张及两张就绪时间，包含路由和消息加载。
- 列表初始定位末尾，先向上滚动 440 px 脱离自动跟随，70 ms 后按动画帧用 1.5 秒扫至顶部，停留 850 ms。统计扫动至停留结束的调用次数、扫动期间超过 33.5 ms 的帧间隔、停止至第一条回复图表就绪的耗时，以及停止时与等待结束时首条消息相对滚动容器的位置。冷、热指返回目标区域时是否曾经生成过图。
- [固定高度对照实验](<../../Mermaid 重渲染问题分析与优化.md>)另行保留。该实验每块 600 px，31 节点组直接取消防抖会让长帧从 0 增到 23。下表测的是可变高度的真实应用列表，两组数据不能混算。

| 场景     | 每图节点 | 引擎新增调用 | 首张就绪（ms） | 两张就绪（ms） | 滚动长帧 |
| -------- | -------: | -----------: | -------------: | -------------: | -------: |
| 切回会话 |       10 |        2 → 0 |       385 → 61 |       415 → 61 |        — |
| 切回会话 |       31 |        2 → 0 |       420 → 69 |       484 → 69 |        — |
| 冷滚动   |       10 |        2 → 3 |      473 → 233 |              — |    0 → 0 |
| 冷滚动   |       31 |        3 → 3 |      318 → 251 |              — |    0 → 0 |
| 热滚动   |       10 |        2 → 0 |       487 → 17 |              — |    0 → 0 |
| 热滚动   |       31 |        3 → 0 |       308 → 14 |              — |    0 → 0 |

两版停止后均保持在顶部，首条消息上缘相对容器为 40 px，等待结束后仍为 40 px。冷滚动统计包括停留阶段及附近图，本次 10 节点组比原版多计算一张，31 节点组不变。回看时两组均不用重新计算。长帧数据只代表这台设备和这条路径，未逐帧录屏分析所有中间位置。

### 验收范围

| 项目          | 验证结果                                                                                                                                                                                                                                          | 边界                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| A1 回看       | Web 和 Electron 均在重启后显示两张图，引擎新增 0 次。打开三图文档时只计算两张新图。切会话和热滚动见上表。                                                                                                                                         | 独立测试配置目录，保留相同源和身份。未测实际后端响应延迟。                                                                 |
| A2 调度       | 运行时测试验证同键合并、跨 Scope 串行、滚动时读盘、取消及可见任务越过空闲任务。滚过后目的图均就绪。                                                                                                                                               | 取消靠测试控制任务时序，页面计数包含已开始的计算。                                                                         |
| A3 主题       | Web 跟随系统浅 → 深 → 浅，重启后累计调用 0 → 3 → 3。组件测试验证首次挂载、重挂及切回原主题。                                                                                                                                                      | 未在桌面端改变操作系统全局主题。                                                                                           |
| A4 生命周期   | Chromium 真实 IndexedDB 测试覆盖跨页、重开、换用户和服务、退出后保留、旧写入取消、LRU 和配额重试。Web 禁用存储后仍生成三图。                                                                                                                      | 共享策略调整后单独复测存储与工作区生命周期。配额异常由脚本注入，退出通知与遮罩由会话及组件测试覆盖。未用真实账号填满磁盘。 |
| A5 阅读与编辑 | Web 和 Electron 验证全屏缩放、Esc、编辑后立即保存。Web 验证复制源码、SVG 箭头、PNG 文件和 MMD 内容。同一回复内五张图初始生成四张，滚动查看后五张均显示。680 px 窗口三档字号下控件与图表不再重叠，拖动生效。流式正文、推理、中止和重试有集成测试。 | 桌面端用当前 main、preload 和桌面前端构建启动实际 Electron 45.7.0 窗口，未测试安装包、原生下载对话框或真实后端持久化。     |
| A6 安全与性能 | Web 将三条记录改为含外部图片的 SVG，重载后重新生成三图，外部请求 0 次。新增流程图边标签、时序图、类图、状态图和饼图测试。修正普通文字中的 CSS 示例误判，保留对编码外部引用的拒绝。                                                                | 测试覆盖代表性图形和输入，未穷举 Mermaid 全部语法。                                                                        |

重启测试保留本地配置目录，关闭并重新启动进程。单次抽样中，从页面导航开始到检测到两张图片可用，Web 约 465 ms，Electron 约 556 ms，包含页面加载和路由恢复，不含进程启动前段。Web 两次 IndexedDB `entries.get` 从发出到成功回调分别为 0.3 和 6.2 ms，不含连接、事务提交、SVG 校验及图片解码。此处仅验证重启能复用，启动计时与滚动数据分开解读。

### 初版工程验证

- `pnpm --filter web exec node scripts/mermaid-store.browser.mjs`、`check:deps`、`typecheck`、`lint`、`test`、`build`、`build:desktop` 均通过。依赖边界 24 项通过，未改动生成路由与依赖白名单。Web 不再直接依赖或扫描 `@streamdown/mermaid`。保留原有 `session-provider.tsx` Hook 依赖提示和 Vite 大分块提示。
- `pnpm test` 通过，Agent 195 项、Web 725 项、Desktop 19 项。临时插桩、模拟接口、配置目录和截图不进入仓库。

### 跨账号共享调整复测

在 Web 生产构建中使用隔离的 Chromium 配置和模拟身份接口。账号 A 打开含三张图的文档，通过设置页面退出。切换到账号 B 后，先打开无图会话，再打开相同文档。这样可以单独统计文档图表，排除登录时默认会话中其他图表的读写。

| 操作                   | 新增引擎调用 | IndexedDB 图表记录数 |
| ---------------------- | -----------: | -------------------: |
| A 首次打开文档         |            3 |                    3 |
| A 退出登录             |            0 |                    3 |
| B 在原页面打开相同文档 |            0 |                    3 |
| B 刷新文档页面         |            0 |                    3 |

B 在原页面直接命中内存，新增图表读取 0 次。刷新后从 IndexedDB 读取 3 次。独立浏览器脚本验证了跨页共享、服务隔离、取消后拒绝写入、重开、LRU、额度重试和 v1 升级。未重复测试 Electron 的账号切换或使用真实账号。

调整后 `pnpm test` 通过，Agent 195 项、Web 724 项、Desktop 19 项。删除两项旧退出清理回调用例，增加一项跨账号复用与失效回调测试。Web 类型、依赖边界、lint、Web 构建及桌面前端构建均通过，桌面构建使用本机回环服务地址。

### 缩放控件与聊天观察范围复测

使用 Web 生产构建、模拟消息和 Chromium 160，视口 1280 × 900。调整前为 `4fd5b8d`，调整后同时应用左下角竖排控件和 960 px 观察距离。聊天内联图、放大视图和 680 px 宽的文档窗口均验证了放大、缩小和适应窗口，默认状态下工具栏未遮挡图表。未单独复测 Electron 窗口。

- 同一页面连续六条消息的样本总高分别为 516 px（短文本）、1,422 px（10 节点图与提问交替）和 972 px（31 节点图与提问交替）。聊天观察距离取列表的稳定估值 `6 × 160 px`，不改变额外挂载的消息数。文档沿用 300 px。
- 在一条长回复中，让尚未生成的图表停在视口下方 600 px 处 900 ms，再滚入视口。三次对照中，原版都要等到进入视口后才就绪，从发起第二次滚动到图片解码完成的中位时间为 238 ms。调整后三次均在进入视口前就绪。此处测量图片解码，不含屏幕实际绘制。
- 按原有长会话滚动方法各跑三次。两版在 1.5 秒快速扫动期间均未启动新计算，也未观察到超过 33.5 ms 的帧间隔。计入停滚后的 850 ms，10 节点组的冷图调用中位数从 3 增到 4，31 节点组从 3 增到 6。热滚动两组均无新增计算。扩大观察距离需要在停留时多计算附近图表，直接跳到未缓存的远处仍需等待。
