# 会话导航与写操作状态实现计划

> **面向代理式工作者** 使用 superpowers:executing-plans 在当前工作区采用 Inline Execution，按复选框逐任务执行。项目规则优先，不创建 worktree 或派发子代理。

**目标** 需要读取历史时，点击即高亮目标并显示骨架屏。切换、删除和创建分支均不再使整列会话闪烁，迟到的响应不能覆盖用户的新选择。

**架构** Provider 内的一条导航流程决定选择、提交和恢复。工作区 Mutation Cache 按对象提供写入进度，现有 runExclusive 在同一轮事件内防重。保留侧栏快照、Zustand 运行时和 SDK 消息的现有归属。

**技术栈** TypeScript、React、TanStack Router、TanStack Query v5、Zustand、Vitest、Testing Library、pnpm、Web 与 Electron。

**规格** [已确认的详细设计](../specs/2027-01-01-conversation-operation-state-design.md)。实施前通读两份文档，按设计第 8 节验收。

## 全局约束

- 从仓库根执行。下文 W = `apps/web/src`，C = `W/features/chat/conversations`，B = `W/features/chat/components`，P = `W/features/chat/pages`，R = `W/features/chat/runtime`，U = `W/components/assistant-ui/elements`。文件列表中的前缀按此展开。按 Task 1–7 顺序执行，最后一项交付验收记录。
- 按 L2 在已有模块内调整。遵守 `apps/web/scripts/architecture/rules.mjs`。AppShell 与路由负责组合，chat 的 pages、runtime、components、integrations 只通过既有方向消费 conversations。通用 assistant-ui 只接收展示字段和回调。禁止反向导入业务、修改白名单、新建全局状态、添加依赖、修改后端或数据库。无待授权的 L3 调整。
- 复用原始 Scope 与其 QueryClient。`retry=false`、`networkMode='always'`。历史首屏 `limit=50`。只中断导航专属读取，Scope 失效后不写入、不提示、不跳转。禁止缓存分支正文、持久化写请求、记录敏感载荷、自动重放、预取或新增消息缓存。鉴权、离线、身份遮罩、历史上翻、模型保存队列和后台生成上限保持原规则。
- 保持 `select(id: string): Promise<boolean>`、`fork(id: string, messageId: string): Promise<boolean>`、`remove(id: string): void`。select 只在成功选中时返回 true，fork 以创建成功为准。读取失败与写失败独立。保留导航错误和按对象区分的写错误，禁止单个全局错误覆盖全部操作。
- 执行前用 `git status --short` 核对工作区。每个行为任务先跑所列现有套件建立基线，再加用例、确认因真实缺陷失败、最小实现、原命令复跑。测试片段给出用例名和关键断言，使用对应文件的真实入口、可控 Promise 和真实工作区 QueryClient。测试不重写状态机，不锁定文案、CSS 类名或尺寸。视觉验收见 Task 7。
- Context 必填字段随变更同一任务同步更新 `P/chat-page.test.tsx`、`R/chat-runtime-host.test.tsx`、`R/conversation-runtime-slot.test.tsx` 中的完整替身。每个任务提交前运行 `pnpm --filter web typecheck`、`pnpm --filter web check:deps`，预期均退出 0。核对实际依赖方向和暂存差异，勾选已完成步骤。执行完整计划时每项独立提交，只暂存本项文件和计划进度，Task 1 同时纳入尚未跟踪的配套规格与计划。用 `git diff --cached --check` 和 `git diff --cached --name-only` 确认无空白错误、不含无关文件。排除已有的 AGENTS.md 和 docs/roadmap.md 改动。仅编写计划时不提交。

## 审查重点

1. Task 1–2 覆盖 A → B → C、回点 A、后退、草稿转正和启动抢占。旧响应不能提交、清错或关闭新骨架。
2. Task 2、7 检查真实绘制。目标标题下不能出现旧消息、可操作的旧文档或空白帧，侧栏菜单不能集体出现。
3. Task 3、5 验证同步双击、模型队列、运行占位与同会话冲突。不同会话能并行，同源不能重复执行。
4. Task 4–6 覆盖并发删除、丢失响应、核对失败、最后一条和恢复失败。不得复活已删行、重复写入或回退到已删地址。
5. Task 1、3、5–7 检查离开页面、切换账号、过期回调和缓存载荷。旧工作区不影响新身份，Mutation 中不得保留消息正文。

---

## 文件与职责

| 边界         | 新增文件                                          | 修改文件及职责                                                                                                                                                                                                                            |
| ------------ | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 导航         | `C/use-navigation-intent.ts` 管理序号、取消和事务 | `C/use-conversation-navigation.ts` 处理读取、路由、恢复，`C/use-draft-conversation.ts` 协调转正，`C/api.ts` 传递 signal                                                                                                                   |
| 会话组合     | `C/use-thread-writes.ts` 统一删除、分支及对象错误 | `C/conversations-provider.tsx`、`C/conversations-context.ts`、`C/conversation-controls.ts` 组合状态与命令，`C/use-conversation-actions.ts` 保留改名、配置保存，`C/organization-writes.ts`、`C/use-organization-actions.ts` 复用互斥和投影 |
| 数据与运行时 | 不新增缓存                                        | `C/sidebar-state.ts`、`C/sidebar-projection.ts` 维护修订与计数，`C/runtime-store.ts` 释放目标，`W/lib/storage/workspace-storage.ts` 有条件清理位置                                                                                        |
| 页面与侧栏   | 不新增页面                                        | `W/app/app-shell.tsx`、`W/routes/chat/$threadId.tsx`、`P/chat-page.tsx` 协调标题和内容，`B/conversation-list.tsx`、`B/conversation-menu.tsx`、`B/new-conversation-button.tsx` 消费对象状态                                                |
| 消息入口     | 不新增通用业务 Hook                               | `R/chat-runtime-view-context.tsx`、`R/conversation-runtime-slot.tsx` 处理 Portal 和发送准入，`B/assistant.tsx`、`U/thread-actions-context.ts`、`U/assistant-message.aui.tsx` 显示消息局部进度                                             |
| 验收         | 在本计划末尾填写记录                              | 下列任务扩展现有测试文件，沿用现有路由、请求和运行时测试设施                                                                                                                                                                              |

### Task 1：允许新选择取代在途读取，统一所有导航入口

**文件** 新增 `C/use-navigation-intent.ts`。修改 `C/api.ts`、`C/use-conversation-navigation.ts`、`C/use-draft-conversation.ts`、`C/conversation-controls.ts`、`C/conversations-provider.tsx`、`C/conversations-context.ts`。测试 `C/api.test.ts`、`C/conversations-provider.test.tsx`、`C/workspace-recovery.test.tsx` 和全局约束所列替身。

**接口** `useNavigationIntent(scope: Scope)` 提供 `begin(source: Source, targetId: string | null, phase: Phase): Ticket`、`advance(sequence: number, phase: Phase, targetId: string | null): void`、`current(sequence: number): boolean`、`finish(sequence: number): void`、`invalidate(): void`、`sequence(): number` 及响应式 `navigation: Navigation | null`。Source、Phase 取规格第 3 节 Navigation 对应联合类型，`Ticket = { sequence: number, signal: AbortSignal }`。在 Provider 创建一次，传给草稿与导航。Context 输出 `selectedThreadId: string | null`、`navigation: Navigation | null`、`navigationError: { id: string, message: string } | null` 与 `retryNavigation(): void`。advance 只允许当前序号补齐目标和推进阶段，finish 后保留最后序号供自动打开资格检查。同步更新真实事务，React 只发布其快照。

- [x] 运行 `pnpm --filter web test src/features/chat/conversations/api.test.ts conversations-provider workspace-recovery`，记录基线。
- [x] 扩展 Provider 的 Probe 增加选择 C 与目标 ID 输出。新增 `it('commits C when cancelled B resolves last')`，在 A 上连续选 B、C，C 先成功，再分别令 B 成功、失败。断言 `expect(signalB.aborted).toBe(true)`、`expect(screen.getByTestId('loaded')).toHaveTextContent('thread-c')`，同时核对 URL、最近位置、错误和仅一次 C 历史读取。覆盖重复点 B、回点 A、文件夹草稿和忽略 signal 的请求。
- [x] 在真实 memory router 测试中增加 `it('ignores stale startup and draft promotion after a later choice')`。覆盖外部后退、编码 ID、离开聊天、Strict Mode 和 Scope 终止。更新 workspace-recovery 中**后退**遇到 403/404 的旧预期，仍有效的 A 应成为 replace 目标，`expect(router.state.location.pathname).toBe('/chat/a')`。保留首次历史被拒后打开草稿、未知深链和单行补查测试。
- [x] 在 API 测试对真实 RPC 传入可取消 signal，验证捕获的 fetch 信号随调用方或 Scope 任一中止而中止，URL 不含 signal。复跑基线命令，确认旧实现丢弃 C、错误回退或未取消请求。
- [x] 在 `C/api.ts` 将现有第三参扩为 `ConversationMessagesOptions & { signal?: AbortSignal }`，保留第四参 fetchImpl。仅把 signal 作为 RPC init 传给 workspaceFetch。普通分页和编辑恢复不带导航 signal。更新原有精确参数断言，仍检查 limit、before。
- [x] 实现事务与 select。相同在途目标共享 Promise。先使被取代事务失效再走快速路径，不能让回点 A 提前返回。只在有有效记录时复用运行时及对应分页。其他目标先发布 loading-history，再解析行和首屏。提交前重读最新行以保留同期改名。所有 await、catch、finally 和写位置前检查 Scope、序号和目标，旧 finally 不能结束新事务。
- [x] 将启动、重试、点击、外部地址变化、离开和草稿入口接入同一事务。浏览器直接导航按解码路径处理。内部 navigate 前登记序号和目标，路由确认只消费匹配的内部提交，真实前进后退仍可触发。先保留回退实例，读取成功并确认路由后再激活与写位置。失败仅由最新事务处理 replace，过期 false 不得触发回跳。普通失败可重试，403/404 排除目标且禁止重露其旧消息。
- [x] 草稿创建按 runtimeKey 防重。旧草稿转正只更新自身记录和归档，仍是回退对象时同步正式 ID，不覆盖新选择、模型和文件夹。首次加载继续使用 URL、已存位置、最新会话、草稿的恢复顺序。过渡期仅保留原删除和分支的 runTransition，导航不再借此串行化。Task 2 前原 UI 由导航是否忙碌与旧写锁临时合并派生，不能新存一个布尔状态。
- [x] 复跑本项测试，预期全部通过。确认运行中的 A 未被停止、回到已运行会话无多余消息读取，导航失败时保留 A。
- [x] 完成全局检查并提交 `refactor(chat): 统一会话导航并取消过期历史读取`。

### Task 2：即时呈现目标和骨架，保持侧栏与内容安全

**文件** 修改 `W/app/app-shell.tsx`、`W/routes/chat/$threadId.tsx`、`P/chat-page.tsx`、`R/chat-runtime-view-context.tsx`、`R/conversation-runtime-slot.tsx`、`B/new-conversation-button.tsx`、`B/conversation-list.tsx`、`B/conversation-menu.tsx`、`C/conversations-provider.tsx`。测试 `W/app/app-shell.test.tsx`、`P/chat-page.test.tsx`、`B/new-conversation-button.test.tsx`、`B/conversation-list.test.tsx`、`B/conversation-section.test.tsx`、`R/chat-runtime-integration.test.tsx`。同步 `R/chat-runtime-host.test.tsx`、`R/conversation-runtime-slot.test.tsx` 的 Context 替身，Task 1 增加必填字段时即同步这些替身。

**接口** 消费 Task 1 的 selectedThreadId、navigation、navigationError、retryNavigation。`useChatRuntimeViewTarget()` 增加 `markMounted(runtimeKey: string, element: HTMLDivElement): () => void` 和 `mountedTarget: ChatRuntimeViewTarget | null`，以节点和 key 同时匹配判定挂接。新建按钮接收 `disabled: boolean`，仅从原有离线限制派生。

- [x] 运行 `pnpm --filter web test app-shell chat-page conversation-list conversation-section new-conversation-button chat-runtime-integration chat-runtime-host conversation-runtime-slot` 建立基线。
- [x] 在 AppShell 挂起 B、C 两次历史请求。`it('keeps one skeleton and allows a second selection')` 断言 `expect(buttonB).toHaveAttribute('aria-current', 'page')`、`expect(buttonC).toBeEnabled()`、`expect(newButton).toBeEnabled()`。点击 C 后 `expect(screen.getByRole('status')).toBe(skeleton)`，用 within 将 status 查询限定在消息区。核实标题跟随 C，原消息、输入入口、文档及浮层不可操作，失败可恢复。
- [x] 将旧 pending 骨架测试改为实际导航状态。补充 `it('waits for the matching portal before revealing content')`，目标运行时已注册但 Portal 尚未提交时，`expect(messageArea).toHaveAttribute('aria-busy','true')`。恢复后可发送，首屏 ready 不提前报告。复跑确认旧 UI 禁用其他行或提前隐藏骨架。
- [x] AppShell 将选中 ID 传入当前会话列表。聊天页标题、草稿工具栏显示跟随目标，未知标题用“加载中…”。保留触屏、键盘和窄屏行为，避免改动滚动定位规则。新建与整列不再消费导航状态作为 disabled。移除菜单触发器 disabled 时覆盖默认隐藏的透明度规则。尚未迁移的写操作暂用原写锁保护，Task 5 移除。
- [x] 路由保留 Scope 失效保护，去掉聊天整页 hidden/inert。把有效路由 ID 传给 ChatPage，统一判定 URL、导航目标和已加载 ID。错误且无有效内容时优先展示重试页。等待时只在消息区挂载稳定骨架，删除 150ms 延迟及 200ms 入场淡入，保留呼吸动画与减少动态效果偏好。
- [x] 将 Portal 目标注册与“已绘制内容可见”分开。允许匹配运行时在遮蔽下挂接，Portal 内用布局阶段回报节点，清理只解绑同一实例，避免循环等待或旧回调误报。相同判定控制 aria-busy、消息可交互性与 useChatPageReady。旧文档区域隔离并保留宽度与展开偏好。身份遮罩和后台 Runtime Host 保持挂载。
- [x] 复跑基线命令，预期通过。同步 AppShell 与 ChatPage 的模拟 Host 和 Slot 测试中的 view context 替身。模拟 Host 需在 Portal 子组件布局时真实触发挂接回报，保留集成测试覆盖生产入口。绘制效果另在 Task 7 验收。
- [x] 完成全局检查并提交 `fix(chat): 切换时立即显示骨架并保持导航栏稳定`。

### Task 3：创建分支按消息反馈，写成功与自动打开分离

**文件** 新增 `C/use-thread-writes.ts`。修改 `C/organization-writes.ts`、`C/use-organization-actions.ts`、`C/use-conversation-actions.ts`、`C/use-conversation-navigation.ts`、`C/conversation-controls.ts`、`C/conversations-provider.tsx`、`C/conversations-context.ts`、`W/app/app-shell.tsx`、`B/conversation-list.tsx`、`B/conversation-menu.tsx`、`B/assistant.tsx`、`R/conversation-runtime-slot.tsx`、`U/thread-actions-context.ts`、`U/assistant-message.aui.tsx`。测试 `C/conversations-provider.test.tsx`、`C/use-organization-actions.test.ts`、`R/conversation-runtime-slot.test.tsx`、`R/chat-runtime-integration.test.tsx`、`U/thread-actions.test.tsx`、`B/conversation-list.test.tsx`。

**接口** `activeThreadWrite(scope: Scope, id: string): string | null` 只读现有同步锁。`useThreadWrites(controls: ConversationControls, navigation: WriteNavigation)` 提供 fork、`forkingMessageId(id: string): string | null` 和对象错误。`WriteNavigation` 提供 `sequence(): number` 及 `offerFork(sourceId: string, sequence: number, result: ForkConversationResponse): void`。错误用 `{ id: string, operation: 'rename' | 'fork' | 'delete', message: string, messageId?: string }`，按对象与操作清理。`ThreadActions` 增加 `forkingMessageId?: string | null`、`forkDisabled?: boolean`。

- [x] 运行 `pnpm --filter web test conversations-provider use-organization-actions conversation-runtime-slot chat-runtime-integration thread-actions conversation-list` 建立基线。
- [x] 在真实 Provider 增加 `it('publishes a fork once without stealing focus after A to B to A')`。延迟分支，同步双击再切走并回来。断言 `expect(apiMocks.forkConversation).toHaveBeenCalledTimes(1)`、`expect(screen.getByTestId('loaded')).toHaveTextContent('thread-a')`，列表含唯一新行、源消息进度可恢复。保留原地成功零额外历史读取的用例。
- [x] 用 `it('blocks only conflicting writes and allows typing during fork')` 覆盖同一会话的分支、模型队列、改名、移动和发送双向冲突。另一会话写入能完成。真实输入框断言 `expect(input).toBeEnabled()`、`expect(send).toBeDisabled()`、`expect(requests).toHaveLength(0)`。补测已创建但跳转失败、切换身份、分支失败后按钮恢复，读取实际 Mutation 记录断言 `expect(forkMutation.state.data).not.toHaveProperty('messages')`，选用只返回新 ID 的结果。
- [x] 复跑本项命令，确认旧逻辑抢回导航或阻止选择、失去局部进度。
- [x] 从 useConversationActions 移出 fork。将 `runExclusive(scope, 'thread', id, 'fork:' + messageId, work)` 包在 mutateAsync 外，使用 `['chat','message','fork']` 和 `{ id, messageId, sequence }`。在 mutationFn 内接收完整结果，校验原 Scope，分页模式合并 applyRow 并核对所属页，legacy 用 upsert。仅向缓存返回 `{ id: string }`。后台合并不得触发 reveal。导航与核对独立捕获失败，不让它们延长写锁或触发第二个 POST。
- [x] 用 Task 1 序号和实时路由判定 offerFork。仍在来源、序号相同且无其他导航时，以返回消息、`hasMore=false`、`nextCursor=null` 提交新会话。否则立即丢弃正文，不创建后台实例。打开失败提示“分支已创建，可从会话列表打开”，重试只读历史。响应丢失时核对列表，不靠标题猜测成功。
- [x] 由 useMutationState 投影源 ID 和消息 ID。保留 thread 前缀的组织写入订阅，另行合并 fork 的冲突资格。将操作错误的 set/clear 入口放在 Provider，改名和分支共用，按 id、operation 和 messageId 区分。通过现有模型保存队列提供 `isSavingModel(id: string): boolean` 供命令准入，反向检查同步锁。改名错误转至行内，分支错误由消息附近或侧栏承接，原错误映射继续生效。删除暂留旧入口并复用相同的 thread 锁。
- [x] Slot 将状态下传 Assistant 与 ThreadActions，去掉消息组件本地 forking。禁止源会话生成中或已占位时分支。分支期间保留 canEditInput，限制 canSend、编辑提交、离线重试和重新生成。发起发送前同步检查锁，不能只检查已渲染的 disabled。其他会话保持独立。
- [x] 复跑本项命令，预期全绿。确认同一请求只有一次合并和一次导航，Scope 退出后无副作用。
- [x] 完成全局检查并提交 `refactor(chat): 按消息管理分支创建并保护最新选择`。

### Task 4：让删除后的本地清理精确到单个会话

**文件** 修改 `C/sidebar-state.ts`、`C/sidebar-projection.ts`、`C/runtime-store.ts`、`W/lib/storage/workspace-storage.ts`、`C/use-conversation-actions.ts`。测试 `C/use-sidebar-pages.test.ts`、`C/chat-runtime-registry.test.ts`、`W/lib/storage/workspace-storage.test.ts`、`C/conversations-provider.test.tsx`。

**接口** 保留 `removeRow(id: string): void`、`detachRuntime(runtimeKey: string): void`，增加 `isDeleted(id: string): boolean` 只读已删集合、`clearPositionIfMatches(scope: Scope, kind: Kind, expected: string): void`。新增 `removeConfirmedRow(state: SidebarState, id: string): SidebarState` 供 removeRow 使用。

- [x] 运行 `pnpm --filter web test use-sidebar-pages chat-runtime-registry workspace-storage conversations-provider` 建立基线。
- [x] 增加 `it('removes pinned and unpinned rows once while an older page resolves')`。从同文件夹一条置顶、一条普通开始，移除置顶两次，断言 `expect(folder).toMatchObject({ totalCount: 1, count: 1 })`。再删普通行并放行迟到页，断言 `expect(store.snapshot().byId.has(id)).toBe(false)`，两项计数均为 0。保留其他分组、分页和无关修订。
- [x] 增加 `it('detaches only the active key being removed')` 和 `it('clears only a matching saved position')`。断言 `expect(store.getState().activeRuntimeKey).toBeNull()`，其他运行中与占位记录仍在。保存位置已改成 B 时清理 A，`expect(readPosition(scope,'thread')).toBe('B')`。覆盖浏览器存储抛错、内存回退、其他账号和文件夹位置。
- [x] 复跑本项命令，确认旧状态出现计数未扣、残留活动键或失效位置。新函数先建立可编译入口再观察行为失败。
- [x] 在 sidebar-projection 由最新行和 detach 计算新状态，已置顶只扣 totalCount，普通行两项都扣，已不存在直接返回。sidebar-state 维护删除标记、快照版本和 latestThreadId，晚到分页不恢复已删 ID。使用 removeRow 的真实路径验证。
- [x] 修正 detachRuntime 的活动键、绑定与占位释放。存储按实际读取优先级检查 fallback 和持久值，只清匹配的目标。接入现有成功删除路径，不调用 clearPositions。工作区退出后不得写存储。
- [x] 复跑本项命令，预期通过。核实失败删除未提前执行清理。
- [x] 完成全局检查并提交 `fix(chat): 删除会话时精确清理侧栏计数和运行时位置`。

### Task 5：按会话执行删除，统一后继选择并移除全局锁

**文件** 修改 `C/use-thread-writes.ts`、`C/use-conversation-actions.ts`、`C/use-conversation-navigation.ts`、`C/use-navigation-intent.ts`、`C/conversation-controls.ts`、`C/conversations-context.ts`、`C/conversations-provider.tsx`、`W/app/app-shell.tsx`、`B/conversation-list.tsx`、`B/conversation-menu.tsx`、`B/assistant.tsx`、`P/chat-page.tsx`、`R/conversation-runtime-slot.tsx`。测试 `C/conversations-provider.test.tsx`、`C/workspace-recovery.test.tsx`、`B/conversation-list.test.tsx`、`B/conversation-section.test.tsx`、`P/chat-page.test.tsx`、`R/chat-runtime-host.test.tsx`、`R/conversation-runtime-slot.test.tsx`、`R/chat-runtime-integration.test.tsx`、`W/app/app-shell.test.tsx`。

**接口** 扩展 Task 3 的 useThreadWrites，输出 remove、`isDeleting(id: string): boolean`。扩展 WriteNavigation，提供 `beforeDelete(id: string): void`、`onRemoved(id: string): void` 和 `recoverSelection(excluded: ReadonlySet<string>): Promise<void>`。后两者也供失效对象清理和后继选择使用。列表接收 isDeleting 和对象错误，继续通过 onDelete 提交。将 Task 4 的成功清理从原 useConversationActions 移入 useThreadWrites，保留单一调用点。

- [x] 运行 `pnpm --filter web test conversations-provider workspace-recovery conversation-list conversation-section chat-page chat-runtime-host conversation-runtime-slot chat-runtime-integration app-shell` 建立基线。
- [x] 增加 `it('deletes B without disturbing A or disabling C')`。用真实确认框发起删除，挂起 DELETE，断言 `expect(inputAfter).toBe(inputBefore)`、`expect(buttonC).toBeEnabled()`、`expect(buttonB).toHaveAttribute('aria-disabled','true')`，焦点与键盘均无法再次提交 B。替换旧整列 disabled 用例，确认分页与 legacy 两种菜单均只禁用冲突项。AppShell 的删除后历史读取断言需允许 signal 参数，仍验证目标和 limit=50。
- [x] 增加 `it('prefers B in either completion order when deleting A')`，排列删除确认和历史返回顺序，验证 `expect(screen.getByTestId('loaded')).toHaveTextContent('thread-b')`，A 已删时 B 失败不恢复 A。覆盖并发删 A/B、删除加载中目标、离开聊天、最后一条转草稿、活动文档 409、未释放占位、取消超时和模型保存冲突。超时断言 `expect(apiMocks.deleteConversation).not.toHaveBeenCalled()`。
- [x] 复跑本项命令，看到全局禁用、错误自动跳转或停稳前发出 DELETE 的失败。
- [x] 删除入口在用户确认后同步检查模型队列和冲突，使用 `runExclusive(scope,'thread',id,'delete',work)` 与 `['chat','thread','delete']`、变量 `{ id }`。beforeDelete 撤销尚未完成的同目标导航。阻止目标打开和同源写入，所有控制项同时落实事件处理与同步命令保护，非当前会话可继续工作。
- [x] AppShell 通过现有知识文档 Context 仅检查目标对应的活动任务，已知活动则提示完成或取消，不以 blocksSend 等同活动任务。未知时沿用服务端判断，409 不删行。阻止删除中的目标新建文档任务。stopAndSettle 只观察目标实例和运行占位，订阅 Runtime Store 及必要的 SDK 变化，停稳后才发 DELETE。默认上限 5 秒，超时、退出与完成均释放订阅和定时器。
- [x] 204 后调用 Task 4 清理，另清理脏标记和归档重试。onRemoved 同步校验最新选择和当前路由。已离开不拉回，已选 B 不抢占。删除已加载 A 时清空无效回退和旧页，若 B 正在读取则保留其事务。当前文档面板按被删 ID 关闭（用已删集合核对面板关联的 ID，保留按 ID 区分的判断），不依赖可能被别的删除覆盖的单值。
- [x] 只在确实缺少有效目标时进入 resolving-next。使用一次删除后 reconcile 的结果，优先 latestThreadId，再按 updatedAt、ID 降序。跳过已删、删除中、不可访问和本轮已失败目标。按 Task 1 统一入口 replace，已有运行时直接复用。无候选则开本地草稿。每个候选至多尝试一次，采用最新有效核对结果，旧核对取消不得触发第二次导航。明确失败恢复当前对象操作并保留原错误映射，不自动重启生成。
- [x] 用 Mutation 投影驱动固定槽的局部进度与无障碍说明。移除会话级 pending、pendingRef、runTransition、旧删除逻辑和对应测试替身。Task 2 的消息显示仅依赖导航、错误和挂接状态。检查分页列表、旧版操作按钮、离线新建和改名表单仍有正确保护。
- [x] 复跑本项命令，预期通过。复核待删除 B 不卸载 A 的 Portal，创建分支时不再触发旧锁。
- [x] 完成全局检查并提交 `refactor(chat): 隔离删除状态并按最新导航选择后继会话`。

### Task 6：处理写入结果不确定和删除后的读取失败

**文件** 修改 `C/use-thread-writes.ts`、`C/use-conversation-navigation.ts`、`C/conversations-context.ts`、`C/conversations-provider.tsx`、`C/sidebar-state.ts`、`B/conversation-list.tsx`、`W/app/app-shell.tsx`、`P/chat-page.tsx`。测试 `C/conversations-provider.test.tsx`、`C/workspace-recovery.test.tsx`、`C/use-sidebar-pages.test.ts`、`W/app/app-shell.test.tsx`、`P/chat-page.test.tsx`。

**接口** 复用 Task 5 的 onRemoved、recoverSelection 和现有 `getConversation(scope, id)`，增加 `verifyDeletion(id: string): Promise<void>` 及对象错误的 `action?: 'verify-delete' | 'open-fork'`、`targetId?: string`。navigationError 独立保留失败的读取目标。不能用被取消的 Promise 充当空侧栏。

- [x] 运行 `pnpm --filter web test conversations-provider workspace-recovery use-sidebar-pages app-shell chat-page` 建立基线。
- [x] 新增 `it('verifies a lost DELETE response without replaying it')`。模拟 DELETE 发出后断网，单条 GET 分别返回存在、404、无权限或再次断网。断言 `expect(apiMocks.deleteConversation).toHaveBeenCalledTimes(1)`，手动核对只增加单条 GET，列表第一页缺行不能作为删除凭据。覆盖成功核对期间的重复提交、切换账号和两个对象同时报错。
- [x] 新增 `it('retries only the failed read after confirmed deletion')`。分别令 reconcile 被另一写入取消、刷新报错、后继 404、后继断网。检查 `expect(router.state.location.pathname).not.toBe('/chat/a')`，确认已删 A 不复活、无永久骨架、有效候选最多自动尝试一次。用户重试只增加 GET，取消核对和过期读取不显示错误。
- [x] 复跑本项命令，确认未核对结果、错误被覆盖或重复恢复等实际失败。
- [x] 区分发出 DELETE 前失败、明确业务拒绝、已确认成功和响应不确定。只在结果不确定时持有原保护到第一次独立读取完成，绕过本地命中。存在则保留行并恢复操作，确认不存在则复用清理流程。无权访问时屏蔽失效内容，不宣称删除成功。仍不确定时释放锁并显示“删除结果未确认”，提供核对而非重发。再次主动删除须重新确认。禁止在同一互斥锁内递归等待自己。
- [x] 让多个 reconcile 的等待方跟随最新有效核对，Scope 退出静默结束。核对失败保留已确认修改与侧栏刷新入口。后继明确不可用时排除后继续，网络错误停在候选地址与局部错误页，无候选开草稿。旧地址被替换后不得由路由监听自动重试。失败消息的关闭和重试只清理对应对象及操作。
- [x] 复跑本项命令，预期通过。检查分支丢失响应未重发 POST，已打开别处时侧栏只提供手动入口。
- [x] 完成全局检查并提交 `fix(chat): 核对不确定的删除结果并隔离恢复错误`。

### Task 7：跨模块回归与双端视觉验收

**文件** 在 `docs/superpowers/plans/2027-01-01-conversation-operation-state.md` 的验收记录中填写证据。核对 Task 1–6 的全部差异，没有新增产品接口。本项是验证与记录，不为纯样式添加源码匹配测试。

- [x] 从仓库根运行 `pnpm --filter web test`，预期全量通过。核对规格第 6 节全部交错场景和第 8 节回归项，特别检查恢复、分页、首屏 ready、运行占位、草稿归档与标题修订。
- [x] 运行 `pnpm --filter web typecheck`，预期退出 0，含 RPC 类型生成和所有 Context 替身。
- [x] 运行 `pnpm --filter web lint`，预期退出 0，含架构检查。对照 `git diff` 与各任务提交自审共享组件依赖、状态所有者和调用方，确认无旧会话级 pending、runTransition 或重复消息缓存。保留文件夹、分页等合法局部 pending。
- [x] 在隔离的本地测试工作区准备 A、B、C 和可丢弃的分支数据。使用受控请求或测试后端，禁止删除真实用户会话。确认本地开发配置指向测试后端或已隔离的模拟环境。运行 `pnpm dev:web`，待本地 Vite 就绪后在浏览器完成下列三项。仅关闭本次启动的测试服务后运行 `pnpm dev:desktop`，待 Electron 窗口出现后复验下列三项。两端避免同时占用 3000 端口。
- [x] 分别在正常网络和历史请求延迟 1 秒时录制 A → B → C。逐帧核对第一次绘制即有 B 标题和骨架，切 C 不重启占位，无旧消息、旧文档或白帧。对比无关行、新建按钮和省略号的计算透明度。已在后台生成的会话可直接恢复，不增加历史请求。
- [x] 在两端分别延迟删除与分支响应。验证删除非当前会话时输入与滚动不变、删除当前会话仅确认后过渡、分支只在对应消息显示进度。切去别处后不自动跳回。核对请求记录中同一动作只有一次写入，重试打开分支仅有读取。
- [x] 检查键盘 Tab 和 Enter、触屏或触摸模拟、窄屏抽屉、减少动态效果、文件夹展开及滚动锚点。验证离线新建仍受限、菜单仅按原交互显示。停止本轮启动的测试进程。
- [x] 记录两端实际观察、测试统计、模拟与未验证范围。失败项回到所属任务补证据和修复，重新验收，不将 jsdom 通过当作首帧证明。若需回退，按 Task 6 → 1 逆序评估相关提交，避免拆断新旧上下文契约。没有数据迁移。
- [x] 核对记录和暂存范围，运行 `pnpm exec prettier --check docs/superpowers/plans/2027-01-01-conversation-operation-state.md`，预期退出 0。提交 `fix(chat): 修正历史消息首帧和删除恢复并记录双端验收结果`。

#### 验收记录

| 检查                            | 规划时基线                                                                      | 实施后证据                                                                                                                                                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 相关自动化测试                  | 2027-01-01，代码基线 c26c077，17 个文件、245 项通过，jsdom 提示 scrollTo 未实现 | 2027-01-01，同组 17 个文件通过 284 项。覆盖快速切换、外部路由、工作区切换、启动抢占、草稿转正、分页、首屏就绪、标题修订和运行占位等。                                                                            |
| 全量测试、类型、架构、lint      | 规划阶段未运行                                                                  | pnpm test 通过 217 个文件共 1,679 项（agent 359、web 1,239、desktop 81）。单独运行 web test、typecheck、lint 均退出 0，含架构检查 25 项。未改后端、数据库、依赖或架构白名单。                                    |
| Web 正常与慢网、键盘与触屏      | 规划阶段未实测                                                                  | Chrome 触屏模拟，普通切换 23 帧、历史延迟 1 秒 98 帧。无关标题、菜单和新建的计算透明度始终为 1、1、1。410px 抽屉触摸选择、Tab 和 Enter、展开文件夹、减少动态效果均通过。                                         |
| Electron 正常与慢网、焦点与布局 | 规划阶段未实测                                                                  | Electron 开发窗口，普通切换 33 帧、历史延迟 1 秒 187 帧。无关标题、菜单和新建的计算透明度始终为 1、0、1。Tab 移至对应行菜单，Enter 打开会话。文件夹展开、减少动态效果及服务不可用时离线新建禁用均通过。          |
| 失败恢复、请求次数、未覆盖项    | 规划阶段未实测                                                                  | 两端使用模拟 API 和流式响应。分支成功直接打开时历史 GET 为 0，切走后不抢回焦点。手动打开分支模拟 503，重试只增加一次 GET。后台生成切回未再拉历史。删除结果丢失、并发恢复、过期回调及权限拒绝另用自动化测试验证。 |

**双端检查方法**

本地 3000 端口已有服务，保留该进程。使用项目 Vite 配置在 127.0.0.1 的 45310 端口顺序启动 Web 和桌面渲染端，45311 端口提供独立模拟数据。桌面端使用项目 main 和 preload 源码编译到临时目录，使用隔离的应用数据目录。两端测试结束后已关闭本轮启动的服务。未访问真实会话，未验证真实后端、正式安装包或实体触屏设备。

- 每次从 A 点击 B 开始用 requestAnimationFrame 逐帧记录标题、骨架节点、可见消息、文档文本和计算透明度，并核对慢网截图。两端共 341 个采样帧。第一帧已显示 B 标题与骨架。慢网下切到 C 复用同一骨架节点，旧文档不可见，未采到旧回复或消息区空白帧。
- 普通响应和延迟 950ms 的删除与分支均通过。同一动作仅写一次，创建中按钮局部忙碌。删除非当前会话前后，输入内容和长消息滚动位置（150px）保持不变。删除当前会话等到确认才切换。
- 验收初次发现，已挂载的历史消息会继承遮罩的隐藏状态并产生过渡，删除进度图标还会把普通行标题右移 2px。对已有历史行取消入场过渡，保留新增消息效果，按原图标槽显示删除进度，复测通过。补充错误载荷、知识文档冲突、失效目标和最后一个恢复目标删除失败的回归断言，先观察失败再修复。删除结果未确认时，等单条 GET 核对完成再决定是否提供重新打开入口。
- 测试日志仍有 jsdom 的 scrollTo 未实现和计时器警告。开发窗口有 React 的 script 标签提示，Web 另有一条未定位的资源 404。受控 503 用于读取失败和离线演练。上述提示未使验收断言失败。

**分支自审与最终复测**

- 复现并修正了四个问题。延迟构建的过期路由不再覆盖新地址。分支自动跳转失败后手动打开会清掉旧提示。后继读取连续失败时，重试只读相同目标并保留地址。对已确认不可用的目标，错误提示提供关闭入口。
- 这四个用例均先失败再通过。表内统计为修复后最终一轮结果。当前导航、删除和分支各有独立状态，未发现遗留的会话级 pending 或 runTransition。未修改服务端接口。
