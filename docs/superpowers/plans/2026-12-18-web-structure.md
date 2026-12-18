# Web 源码结构重构实现计划

> **面向代理式工作者：** 使用 superpowers:executing-plans 在当前工作区逐任务执行。按项目规则默认 Inline Execution，不派发子代理，不创建 worktree。步骤使用复选框跟踪，每个 Task 独立提交。

**目标：** 让知识库、知识文档和设置独立于聊天上下文运行，明确身份隔离、会话状态、运行时和界面组件各自的职责。

**架构：** Session 持有用户工作区，应用层负责挂载和遮罩，业务模块通过共享 Hook 获取同一份 Scope。先移除跨功能反向依赖，再移动文件，最后提取逻辑和展示组件。所有阶段都保持现有对外行为。

**技术栈：** pnpm 工作区、TypeScript、React、TanStack Router、assistant-ui、Vite、Vitest、Testing Library、Electron、Playwright。

**规格：** [已确认的 Web 源码结构重构规格](../specs/2026-12-18-web-structure-design.md)，源码基线 `574972c`。执行前同时阅读两份文档。

## 全局约束

- 保持现有页面、Hash 路由、HTTP 接口、共享契约、存储键和数据库结构。
- 只有 Session 可以为工作区分配新世代或取消其请求。保留 `origin`、`userId`、`epoch`、`signal` 和 `onInvalid` 的含义。
- 知识库、文档生成和设置的生产代码不得导入聊天模块。`components`、`hooks` 和 `lib` 不导入具体业务模块。
- 运行时注册表继续管理运行实例、预留和释放，保持最多三个并发运行的限制。
- 不手工修改 `routeTree.gen.ts`。历史设计文档保留当时的路径。不引入状态库，不改变后端或模型策略。
- 每次迁移同时更新源码、相邻测试、相对导入、`@/` 别名、动态导入、`vi.mock`、`importOriginal` 和 README 有效链接。保留原测试覆盖，禁止用源码字符串或文件名断言替代行为测试。

## 审查重点

1. 登录复核期间模型编辑弹窗通过 Portal 渲染。旧界面应隐藏且不可操作，同账号恢复后仍有未保存输入。见 Task 4。
2. A 切换到 B 再切回 A，第一次 A 的异步结果到达。相同 userId 不能让旧请求写回。见 Task 1。
3. 草稿创建失败后重试，或请求未完成时切换草稿。失败要释放预留，迟到的结果不能抢走当前路由。见 Task 7。
4. 历史链接带百分号、无访问权或目标加载失败。保留现有一次解码、回退到草稿和恢复已加载路由的区别。见 Task 8。
5. 删除运行中会话遇到停止超时，或手动改名响应晚于生成标题。不得误删会话或覆盖新标题。见 Task 9。

---

## 文件分工与执行约定

路径以仓库根目录为准。下文 `W` 指 `apps/web/src`，`F` 指 `W/features`，`C` 指 `F/chat`，`V` 指 `C/conversations`，`E` 指 `C/assistant-ui/elements`。这些是文档路径缩写，命令可从仓库根目录直接运行。花括号列举同目录文件，保留原扩展名和相邻测试后缀。

| 任务  | 主要文件和最终职责                                                                                                               |
| ----- | -------------------------------------------------------------------------------------------------------------------------------- |
| 1–2   | `W/components/workspace/workspace-scope.tsx` 提供工作区范围，`W/test/workspace-scope.tsx` 提供测试包装，移除聊天上下文里的 scope |
| 3–4   | `F/auth/{auth-context.ts,password-field.tsx}` 分离认证交互，`W/app/workspace/` 管理身份与导航，`W/app/providers/` 组装 Provider  |
| 5     | `C/{pages,components,conversations,runtime,messages,integrations}/` 物理迁移，不改逻辑                                           |
| 6–9   | `V/conversations-context.ts` 定义外部接口，`V/use-*.ts` 分别管理列表、草稿、导航和操作，Provider 协调状态                        |
| 10–11 | `E/` 内拆分 Thread，`F/knowledge-doc/` 内提取阶段和预览组件                                                                      |
| 12–13 | `F/settings/{account,models}/` 就近组织设置，`W/lib/{http,storage}/` 区分网络和存储，核对桌面入口                                |
| 14    | `README.md` 记录实际结构、依赖方向及关键代码入口，完成双端验收                                                                   |

**基线与提交规则**

- 执行前检查 `git status --short -uall` 和 `git log -1 --oneline`。保留已有工作，区分未跟踪的 spec、plan 与本次任务文件。先运行 `pnpm test:web`、`pnpm typecheck`、`pnpm --filter web build`，记录基线失败和环境限制。
- 各任务先按给出的 Vitest 文件过滤器运行原有行为测试。纯移动和等价提取先确认基线为绿，再执行变更。新增接口先写消费者测试并运行，确认因接口缺失而失败。已有覆盖直接复用。补充旧行为的回归用例应先在原实现上验证预期，若行为不符，先区分既有缺陷与重构回归。
- 每个任务的“验证”包括重跑该任务列出的测试、`pnpm typecheck:web` 和 `git diff --check`。要求全部退出码为 0，测试过滤器必须命中目标套件。Task 2、4、5、9、13 结束时另跑 `pnpm test:web`、`pnpm typecheck`、`pnpm --filter web build`。
- 每个“提交”步骤只暂存本任务文件及对应调用方，检查 `git diff --cached --stat`、`git diff --cached --check` 和实际差异，再用给出的提交消息执行 `git commit -m`。移动使用 `git mv`，涉及共享文件时按块暂存。出现跨账号内容泄漏、草稿重复发送、运行中会话丢失或桌面无法启动时停止推进，隔离并撤回本任务变更，保留用户修改，恢复基线后再继续。

## P0 工作区隔离

### Task 1：提供独立的工作区上下文，迁移五个跨模块调用方

**文件：** 新建 `W/components/workspace/workspace-scope.tsx`、同目录 `workspace-scope.test.tsx` 和 `W/test/workspace-scope.tsx`。修改 `W/routes/__root.tsx`、`F/knowledge-base/{knowledge-page,document-page}.tsx`、`F/knowledge-doc/{knowledge-doc-context.tsx,use-knowledge-doc-run.ts}`、`F/settings/use-model-options.ts`。迁移以上文件的测试及 `F/knowledge-doc/{workspace-run,knowledge-doc-panel}.test.tsx`、`F/settings/{add-model-dialog,conversation-settings,model-settings,versioned-settings,web-search-settings}.test.tsx`。

**接口：** 从 `W/lib/workspace.ts` 导入 `Scope`。新增 `WorkspaceScopeProvider({ scope, children }: { scope: Scope; children: ReactNode }): ReactElement`、`useWorkspaceScope(): Scope` 和 `useOptionalWorkspaceScope(): Scope | null`。测试包装 `withWorkspaceScope(scope: Scope): ComponentType<PropsWithChildren>`，复用 `W/test/scope.ts` 的 testScope；切换用户的测试使用独立控制器和可更新的 Provider 值。

- [x] 1. 在同名测试中使用 renderHook 验证引用一致性、切换和缺失边界。断言 `expect(result.current).toBe(scopeA)`、更新 Provider 后 `expect(result.current).toBe(scopeB)`、`expect(() => renderHook(useWorkspaceScope)).toThrow()`、`expect(renderHook(useOptionalWorkspaceScope).result.current).toBeNull()`。运行 `pnpm --filter web test workspace-scope`，确认新入口尚不存在。
- [x] 2. 在 `WorkspaceMask.Provider` 内、聊天 Provider 外提供 `mounted.scope`。此任务暂时保留聊天的原 scope 参数，两个消费者接收同一引用。严格 Hook 缺少 Provider 时抛错，不通过 ready 状态临时重建 Scope。
- [x] 3. 将五处文件内所有 `useConversations()` 取 scope 的位置改为共享 Hook，包含设置里的两个 Hook。移除对应测试的聊天 mock，使用真实 Scope 包装。原 `use-knowledge-doc-run.test.ts` 若需 JSX 使用测试包装，保留测试文件为 TS。
- [x] 4. 在 `F/auth/session.test.ts` 复用 A/B/A 失效测试，在 `workspace-run.test.tsx` 复用退出后延迟响应、计时保存与无权限文档场景。验证 `expect(oldScope.signal.aborted).toBe(true)`、`expect(onOpenPanel).not.toHaveBeenCalled()`，旧账号结果不能出现在新页面。运行 `pnpm --filter web test workspace-scope src/features/auth/session.test.ts src/features/knowledge-base src/features/knowledge-doc src/features/settings`。
- [x] 5. 提交 `refactor(web): 独立工作区上下文并解除非聊天模块对会话的依赖`。

### Task 2：移除聊天上下文转发的 Scope

**文件：** `C/{conversations-provider,conversation-runtime-slot,chat-runtime-host}.tsx`、`W/routes/{__root,index,chat/$threadId}.tsx`、`W/app/app-shell.tsx` 及引用这些入口的测试。检查 `C/{conversations-provider,chat-runtime-host,conversation-runtime-slot,chat-runtime-integration,workspace-recovery}.test.tsx` 和 `W/test/router.tsx`。

**接口：** `ConversationsProvider({ children, skipSuggestions = false, settleTimeoutMs = 5000 })` 保留原 children 和两个可选 props 类型，去掉 scope。`ConversationsContextValue` 不再有 `scope`。纯 API、`createChatTransport`、`HistoryPagingProvider` 继续显式接收 Scope。

- [x] 1. 用 `rg -n 'ConversationsContext|useConversations|<ConversationsProvider' apps/web/src` 盘点直接和测试调用。先给独立挂载聊天组件的测试提供 Task 1 的包装，真实根路由不再叠加第二个 Scope。
- [x] 2. Provider、运行时宿主、运行槽和聊天路由改读严格 Hook。首页用可选 Hook 区分游客与登录态。AppShell 确实需要列表、创建和选中状态，保留可选聊天上下文。移除旧参数、value 字段、相关依赖数组项和测试对象内多余属性。
- [x] 3. 验证 `pnpm --filter web test src/features/chat workspace-recovery guest-flow app-shell`。复核注册表收到原始 signal，退出能取消运行；访客首页和公开外观页不会触发严格 Hook 异常。
- [x] 4. 用 `rg -n 'features/chat/|(\.\./)+chat/' apps/web/src/features/{settings,knowledge-base,knowledge-doc}` 检查导入和 mock，预期无反向引用。按 `apps/web/tsconfig.json` 的 `@/*` 解析规则复核相对路径、动态导入和转导出，保证没有通过公共层绕回聊天。执行 P0 阶段检查。
- [x] 5. 提交 `refactor(web): 从聊天会话接口移除工作区范围`。

## P1 应用组装

### Task 3：分离认证上下文和密码输入

**文件：** 从 `F/auth/auth-dialog.tsx` 提取 `auth-context.ts`、`password-field.tsx`。更新 `F/auth/guest-home.tsx`、`W/app/{app-shell,app-sidebar}.tsx`、`W/routes/__root.tsx`、`F/settings/{change-password-dialog,settings-tabs}.tsx` 及相关 mock。

**接口：** 保留 `AuthIntent = 'account' | 'draft' | 'login' | { path: string }`。`useAuth()` 继续返回 `openAuth(intent): void`、`draft: string`、`setDraft(text: string): void`、`takeGuestDraft(): string | null`。`PasswordField({ id?, label?, register }: { id?: string; label?: string; register: boolean }): ReactElement` 保留默认 id、自动填充、显示切换和长度规则。

- [x] 1. 运行 `pnpm --filter web test guest-flow account-settings app-sidebar settings-layout`，核对认证与修改密码场景。
- [x] 2. 移出类型、Context、消费 Hook 和密码框。AuthDialog 继续负责登录、注册、暂停提示、表单和复核，避免子模块回引弹窗。按实际使用分别导入，去掉旧导出。
- [x] 3. 验证上一步套件，特别检查暂停时不收集注册凭据、提交时刚好暂停能返回登录、密码框切换不会提交表单。
- [x] 4. 提交 `refactor(web): 分离认证上下文和共享密码输入组件`。

### Task 4：将根路由的工作区生命周期移入应用层

**文件：** 修改 `W/app/app.tsx`、`W/routes/__root.tsx`，新建 `W/app/providers/{app-providers,workspace-providers}.tsx`、`W/app/workspace/{workspace-gate.tsx,use-auth-navigation.ts,draft-transfer.tsx}`。测试使用 `F/auth/guest-flow.test.tsx`、`W/app/{app-storage-failure,desktop-offline,app-shell}.test.tsx` 和 `W/test/router.tsx`。

**接口：** `AppProviders({ children }: PropsWithChildren)` 包裹 RouterProvider，`WorkspaceGate()` 为根路由组件，`WorkspaceProviders({ scope, masked, skipSuggestions }: { scope: Scope; masked: boolean; skipSuggestions: boolean })` 组装私有子树。`DraftTransfer(): null`。`useAuthNavigation(pathname: string, signingOut: boolean)` 返回 `{ intent: AuthIntent | null, deepLink: boolean, openAuth, cancel(): void, clearIntent(): void }`，openAuth 沿用 Task 3。目标选择和重置优先级由 Gate 决定。

- [x] 1. 运行 `pnpm --filter web test guest-flow session app-storage-failure desktop-offline app-shell workspace-recovery`。复用 guest-flow 的模型编辑重验证用例，核对 `expect(screen.queryByRole('dialog')).toBeNull()`、恢复后 `expect(input).toHaveValue('unsaved')` 及同一用户列表仅加载一次。
- [x] 2. 搬移主题、字号、Session 组合，RouterProvider 留在 App。根路由只注册 WorkspaceGate，保留测试路由可注入内存 history。保留 publicPaths、targets、受保护直达、取消登录与触发元素焦点恢复。
- [x] 3. Gate 持有 mounted、reset、redirect、offline 和草稿交接引用。按规格用 epoch 标识私有子树。WorkspaceProviders 保持 hidden、inert、Portal mask、Scope、会话、文档桥、运行时视图、运行时宿主、DraftTransfer、AppShell 的顺序和兄弟关系。
- [x] 4. 验证步骤 1 的套件及应用组装阶段检查。保留 `expect(setText).toHaveBeenCalledTimes(1)`、`expect(send).not.toHaveBeenCalled()`。确认目标不是新对话时不回填，登录复核中不重复挂载，桌面端断网和拒绝存储可重试。
- [x] 5. 提交 `refactor(web): 将身份导航和工作区挂载移出根路由`。

## P1 聊天目录与会话状态

### Task 5：迁移聊天文件及测试，不改变运行逻辑

**文件：** 下表的名称均从 `C/` 移至对应子目录，源文件保留原来的 `.ts` 或 `.tsx`。同时更新 `W/app`、`W/routes`、`F/auth/guest-flow.test.tsx`、`C/assistant-ui` 和 `W/test` 中的导入与 mock。

| 目标目录        | 文件主名                                                                                                                                             |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pages`         | chat-page、landing-page                                                                                                                              |
| `components`    | assistant、conversation-list、new-conversation-button、running-indicator、history-paging                                                             |
| `conversations` | api、conversations-provider、conversation-groups，含 workspace-recovery.test.tsx                                                                     |
| `runtime`       | chat-runtime-host、chat-runtime-registry、chat-runtime-view-context、conversation-runtime-slot、chat-transport，含 chat-runtime-integration.test.tsx |
| `messages`      | linear-thread、message-actions、message-rail、message-time、renderable-messages                                                                      |
| `integrations`  | knowledge-doc-bridge                                                                                                                                 |

**接口：** 保持原有具名导出、类型和函数参数，`chat-actions-context.tsx`、`assistant-ui/` 暂留原位。`KnowledgeDocBridge({ children }: { children: ReactNode })` 继续将草稿 ID 映射到 null，传递面板回调。

- [x] 1. 运行 `pnpm --filter web test src/features/chat guest-flow`。记录原有测试数量，查找 `rg -n 'features/chat/|conversations-provider|chat-runtime|knowledge-doc-bridge' apps/web` 的调用方。
- [x] 2. 按表移动，含 `assistant.slash.test.tsx` 等非标准后缀。将跨目录引用指向新的直接入口，修复 CSS、测试内类型导入和动态 mock。`HistoryPage` 仍从 history-paging 做类型导入，避免新增运行时依赖。
- [x] 3. 验证原套件数量与行为、类型和构建。检查侧栏、设置返回草稿、首次加载知识库、运行中切换与消息分页。确认旧路径没有临时转发层。
- [x] 4. 提交 `refactor(web): 按页面、会话、运行时和消息职责整理聊天目录`。

### Task 6：提取会话契约和列表状态

**文件：** 修改 `V/conversations-provider.tsx`，新建 `V/{conversations-context,use-conversation-list}.ts`。调用方包括 `W/app`、`W/routes/chat/$threadId.tsx`、`C/{pages,runtime,integrations}` 和相关测试。

**接口：** `conversations-context.ts` 导出 `DRAFT_THREAD_ID = 'new'`、`ConversationsContextValue`、`ConversationsContext` 和 `useConversations(): ConversationsContextValue`。下文用 `CV` 指移除 scope 后的 ConversationsContextValue。`useConversationList(scope: Scope, skipSuggestions: boolean)` 返回 `Pick<CV, 'conversations' | 'welcomeSuggestions' | 'previewTitle' | 'applyGeneratedTitle'>` 及以下内部成员。

```ts
type ListControls = {
  setConversations: Dispatch<SetStateAction<ConversationDTO[]>>
  refresh: () => Promise<ConversationDTO[]>
  upsert: (item: ConversationDTO) => void
  nextTitleRevision: (id: string) => number
  isCurrentTitleRevision: (id: string, revision: number) => boolean
}
```

- [x] 1. 运行 `pnpm --filter web test conversations-provider workspace-recovery chat-runtime-integration`，确认首次建议只加载一次、预览不覆盖已有标题、生成标题胜过迟到改名响应。
- [x] 2. 提取 Context 和读取 Hook。Provider 只导出组件。所有消费方及 mock 改从 context 读取，避免 Context 回引 Provider。注册表类型用 type-only import。
- [x] 3. 移动列表 state、欢迎建议 effect、标题预览与修订序号。`refresh` 使用现有 listConversations，失效后不写入；初始加载与删除后刷新都调用它，Hook 不新增一次自动加载。`upsert` 替换已有条目或将新条目置顶，重命名仅更新仍存在的条目。
- [x] 4. 验证步骤 1，确认列表第一次失败后可重试，同一用户复核不重复请求，失效后不显示旧建议。
- [x] 5. 提交 `refactor(web): 提取会话上下文和列表标题状态`。

### Task 7：隔离草稿生命周期和首次发送

**文件：** 新建 `V/use-draft-conversation.ts`，修改 `V/conversations-provider.tsx`。测试使用 `V/conversations-provider.test.tsx`、`C/runtime/conversation-runtime-slot.test.tsx`、`C/runtime/{chat-runtime-registry,chat-transport}.test.ts`。

**接口：** 在 Provider 中保持唯一的 `loadedThreadId`、`page`、dirty 集合和运行时注册表。给后续三个 Hook 传递同一组依赖的必要字段，类型放在 `V/conversation-controls.ts`，只导入类型。将 ConversationsContextValue 作为 CV 类型别名导入，导出 ConversationControls 和 DraftControls 供后续任务使用。pathname 沿用一次解码后的值。

```ts
type ConversationControls = {
  scope: Scope
  pathname: string
  pending: boolean
  loadedThreadId: string | null
  setLoadedThreadId: (id: string | null) => void
  setPage: (page: ConversationMessagesPage) => void
  clearDirty: (id: string) => void
  isDirty: (id: string) => boolean
  registry: ChatRuntimeRegistry
  list: ReturnType<typeof useConversationList>
  runTransition: (operation: () => Promise<void>) => Promise<boolean>
  setError: (error: string | null) => void
}
type DraftControls = Pick<
  CV,
  'draftModelConfig' | 'setDraftModelConfig' | 'ensureDraftThread' | 'create'
> & { openDraft: (replace?: boolean) => void }
```

`useDraftConversation(controls: ConversationControls): DraftControls`。路由跳转在 Hook 内调用 useNavigate。按实际使用的稳定回调或字段组织依赖数组，不把每次渲染新建的组合对象作为 effect 依赖。

- [x] 1. 运行 `pnpm --filter web test conversations-provider conversation-runtime-slot chat-runtime-registry chat-transport`。在现有创建用例旁覆盖同一 key 首次失败后重试，复用测试的会话夹具。用例分别命名为 `retries the same draft after creation fails` 和 `admits a fourth run after releasing a reservation`。关键断言如下，分别放在 Provider 和注册表的用例中。
  ```ts
  apiMocks.createConversation.mockRejectedValueOnce(new Error('offline'))
  await expect(ensureDraftThread(key)).rejects.toThrow('offline')
  await expect(ensureDraftThread(key)).resolves.toBe(created.id)
  expect(apiMocks.createConversation).toHaveBeenCalledTimes(2)
  // 另一个用例先预留 a、b、c
  expect(result.current.tryReserveRun('d', 'd')).toBe(false)
  result.current.releaseRun('a')
  expect(result.current.tryReserveRun('d', 'd')).toBe(true)
  ```
- [x] 2. 在原实现用 act 包裹更新，捕获真实 Context 的 ensureDraftThread，预置第二次成功的 created DTO。确认基线后移动草稿序号、创建请求 Map、草稿模型配置、openDraftPath、openDraft、ensureDraftThread 和 create。
- [x] 3. 同一 key 的并发发送共用请求，finally 只删除对应 Promise。转正更新已有运行时标识，只有当前活动实例可以替换 URL。保留运行槽 beforeSend 的预留与失败释放，禁止草稿 Hook 再预留一次。
- [x] 4. 验证步骤 1 及 `pnpm --filter web test guest-flow chat-runtime-integration`。检查两个不同 key 的结果反序返回仍互相隔离，重复新建不清空正在输入的草稿。
- [x] 5. 提交 `refactor(web): 独立草稿会话创建与转正流程`。

### Task 8：提取历史加载、选择与路由恢复

**文件：** 新建 `V/use-conversation-navigation.ts` 和 `V/conversation-path.ts`，修改 `V/conversations-provider.tsx`。测试使用 `V/{workspace-recovery,conversations-provider}.test.tsx`、`C/pages/chat-page.test.tsx`。

**接口：** `decodePathname(pathname: string): string`、`parseChatThreadId(pathname: string): string | null`；`useConversationNavigation(controls: ConversationControls, openDraft: DraftControls['openDraft'])` 返回 `select: CV['select']`、`applyConversation(item: ConversationDTO, page: ConversationMessagesPage, runtimeKey?: string): void`、`loading: boolean`、`loadFailed: boolean`、`retry(): void`。Provider 按列表、草稿、导航、操作的顺序调用 Hook。

- [x] 1. 运行 `pnpm --filter web test workspace-recovery conversations-provider chat-page`。复用显式目标、记住的位置、首条会话的优先级用例，保留 `expect(selectThread(['a', 'b'], 'missing', 'b')).toBeNull()`。在现有路由测试中通过 renderProvider 验证带裸百分号的目标不崩溃，双重编码只解一次。若路由库在解析前拦截非法编码，在提取后的 `V/conversation-path.test.ts` 直接断言 `expect(decodePathname("/chat/a%")).toBe("/chat/a%")` 与 `expect(decodePathname("/chat/a%2520b")).toBe("/chat/a%20b")`。
- [x] 2. 在 Provider 读取并解码 pathname，移动路径解析函数。提取初次加载、失败重试、读取历史、applyConversation、select 和 pathname 变更监听。保留 initialLoadRef 与 lastPathnameRef 的去重职责，重试清理失败引用。
- [x] 3. 复用已有运行时，切换不取消原会话。403/404 和不可读目标回到草稿，普通加载失败保留当前内容并恢复原 URL。知识库、设置页初次仅加载侧栏列表。保留路由提交晚于内容切换时的 hidden 与 inert。
- [x] 4. 验证步骤 1，再跑 `pnpm --filter web test chat-runtime-integration history-paging`。核对 URL 替换不产生重复历史记录、快速返回仍显示正确消息。
- [x] 5. 提交 `refactor(web): 提取会话导航和历史恢复逻辑`。

### Task 9：分离会话操作及并发保护

**文件：** 新建 `V/use-conversation-actions.ts`，修改 `V/conversations-provider.tsx`、`V/conversation-controls.ts`。验证 `V/conversations-provider.test.tsx` 与 `C/runtime/chat-runtime-registry.test.ts`。

**接口：** `useConversationActions(controls: ConversationControls, openDraft: DraftControls['openDraft'], applyConversation: ReturnType<typeof useConversationNavigation>['applyConversation'], stopAndSettle: (key: string) => Promise<boolean>): Pick<CV, 'remove' | 'rename' | 'fork' | 'updateModelConfig'>`。stopAndSettle 返回 true 表示超时。保留 `remove(id): void`、`rename(id, title): Promise<boolean>`、`fork(id, messageId): Promise<boolean>` 和模型更新的成功或错误联合类型。

- [x] 1. 运行 `pnpm --filter web test conversations-provider chat-runtime-registry`。保留 `expect(apiMocks.deleteConversation).not.toHaveBeenCalled()` 的超时语义以及生成标题晚于发起改名、早于改名响应的场景。
- [x] 2. 将四个操作和逐会话模型配置队列移入 Hook。复用列表的标题修订号、导航的 applyConversation、Provider 的 runTransition 与 stopAndSettle。保持 5000 ms 默认等待，超时不删除。删除非当前会话不把知识库或设置页面切回聊天。
- [x] 3. Provider 保留单份状态、运行注册表、切换互斥、超时处理和 Context 组装。核对 Hooks 不在 Provider 上游消费自己的 Context。验证不同会话各自提交，同会话只接受最新模型结果，失败不污染全局错误，分支失败保留原会话。
- [x] 4. 重跑步骤 1 和 `pnpm --filter web test chat-runtime-integration workspace-recovery workspace-run history-paging`，完成会话阶段检查。
- [x] 5. 提交 `refactor(web): 分离会话操作并统一切换与并发控制`。

## P2 展示组件与公共能力

### Task 10：按交互职责拆分 Thread

**文件：** 从 `E/thread.aui.tsx` 提取 `E/thread-components-context.ts`、`E/{thread-welcome,thread-suggestions,composer,edit-composer,assistant-message,user-message,message-timestamp}.aui.tsx`。检查 `C/components/assistant.tsx`、`E/thread-welcome.test.tsx`、`C/runtime/chat-runtime-integration.test.tsx`。

**接口：** 保持 `Thread: FC<ThreadProps>`、`ThreadWelcome: FC` 及 `ThreadGroupPart`、`ThreadComponents`、`ThreadProps` 的已有导入兼容。`ThreadSuggestions: FC<{ canSend: boolean }>`。`Composer: FC<{ autoFocus: boolean; onKnowledgeDocCommand?: (() => void) | undefined; canSend: boolean; sendDisabledReason?: string }>`。EditComposer、AssistantMessage、UserMessage 保持无参 FC。`MessageTimestamp: FC<{ className?: string }>`。

- [x] 1. 运行 `pnpm --filter web test thread-welcome chat-runtime-integration assistant.test assistant.slash message-minimap virtual-message-list history-paging`。记录欢迎建议输入后隐藏、消息时间、视图卸载再挂载和斜杠命令行为。
- [x] 2. 提取 ThreadComponentsContext 与依赖类型，保留单一 Context 实例。先移动欢迎和建议，再移动输入与编辑框，最后提取两类消息和时间显示。随组件移动独占的动作栏与辅助函数，跨组件共享内容放在无根文件依赖的同级模块。
- [x] 3. ThreadRoot 保留空会话判断、视口、滚动与消息分派。保留原组件覆盖顺序、工具分组、语音消息和 Portal 目标。子文件不得反向导入 thread.aui。此次不拆 tool-fallback、file、image。
- [x] 4. 验证步骤 1。双端验收时用长会话检查向上分页、定位、流式输出、停止后编辑重发与回到底部，记录界面是否跳位或重复发送。
- [x] 5. 提交 `refactor(web): 拆分聊天欢迎区、输入框和消息渲染组件`。

### Task 11：提取知识文档阶段与预览组件

**文件：** 修改 `F/knowledge-doc/knowledge-doc-exchange.tsx`，新建同目录 `knowledge-doc-stepper.tsx`、`knowledge-doc-preview-block.tsx`。复用原 `knowledge-doc-steps.ts`、`knowledge-doc-preview.ts`，保留原 exchange、panel、context、workspace-run 测试。

**接口：** `Stepper({ run }: { run: KnowledgeDocRun })`、`OutlinePreview({ content }: { content: string })`、`DocumentPreviewBlock({ content }: { content: string })` 保留各自的 JSX 或空结果。保留 `KnowledgeDocExchangeProps`、`KnowledgeDocCommandBubble`、`KnowledgeDocExchangeSlot` 和 `selectAnchoredRuns` 的接口。

- [x] 1. 运行 `pnpm --filter web test src/features/knowledge-doc src/features/knowledge-base`，核对确认大纲、正文预览、重试和锚点顺序。
- [x] 2. StepDot 与 Stepper 同处一个文件，共享的步骤计算移到 knowledge-doc-steps。预览只消费 content。保留 Exchange 的最新运行选择、失效判断和动作回调；轮询、取消和草稿计时器仍由原 Hook 和 Context 持有。
- [x] 3. 验证步骤 1。确认切换会话、工作区退出后不再打开旧面板或发出待执行的保存请求；回到原会话读取既有任务，文档列表与详情独立可用。
- [x] 4. 提交 `refactor(web): 分离知识文档步骤展示与内容预览`。

### Task 12：将账号与模型设置归入各自子目录

**文件：** `F/settings/account/` 接收 `account-settings.tsx` 和 `change-password-dialog.tsx`。`F/settings/models/` 接收 `model-settings.tsx`、`add-model-dialog.tsx`、`model-options.ts`、`use-model-options.ts` 及相邻测试。更新 `W/routes/settings/{account,models}.tsx`、`F/settings/{conversation-settings,web-search-settings,versioned-settings.test}.tsx`、`E/{model-selector.aui,model-selector.test}.tsx` 和 `C/runtime/conversation-runtime-slot.tsx` 及测试。

**接口：** 保持 `useModelOptions(): ModelOptions`、`invalidateModelOptions(scope: Scope): void`、`useSettingsForm(initial?: SettingsView, open?: boolean)` 的既有返回结构和默认 open 值 true。保持账户、模型、对话、搜索、外观路由 URL。

- [x] 1. 运行 `pnpm --filter web test src/features/settings model-selector conversation-runtime-slot guest-flow`。核对同 Scope 多消费者只请求一次、失效后重取、请求失败可重试、版本冲突提示重载。
- [x] 2. 按清单移动文件。设置 API、布局、标签、路由位置、对话配置、外观和搜索留在原目录。更新跨模块 mock 路径，缓存和表单仍使用同一份 storeFor，不在移动时重新实现缓存。
- [x] 3. 验证步骤 1，检查普通设置 409 与 identity_changed 仍走各自处理路径。重做 Task 2 反向依赖检查。
- [x] 4. 提交 `refactor(web): 按账号和模型归组设置模块`。

### Task 13：整理请求和存储，保留双端服务地址入口

**文件：** `W/lib/request.ts` 移至 `W/lib/http/request.ts`，从 `W/lib/workspace.ts` 提取 `W/lib/http/workspace-fetch.ts`。`W/lib/workspace.test.ts` 移至 `W/lib/http/workspace-fetch.test.ts`，`W/lib/workspace-storage.ts` 移至 `W/lib/storage/workspace-storage.ts`。复核 `W/lib/{config.ts,service-origin.mjs,service-origin.d.mts}`、`apps/web/vite.config.ts`、`apps/desktop/electron/service.ts`、`apps/desktop/scripts/{build-main,package-resources}.mjs`。

**接口：** `workspace.ts` 保留 Scope 类型和 resolveServiceOrigin 的无 React 转导出。`workspaceFetch(scope: Scope, fetchImpl?: typeof fetch): typeof fetch`、`isIdentityChanged(response: Response): Promise<boolean>`、`request<T>(path: string, init: RequestInit, fetchImpl?: typeof fetch, origin?: string): Promise<T>`、ConversationApiError 及 scopeKey、readPosition、writePosition、selectThread 原样迁移。

- [x] 1. 运行 `pnpm --filter web test workspace config settings-route-storage session` 和 `pnpm --filter desktop test`。记录原有来源校验、拒绝重定向、调用方取消、跨服务隔离和存储不可用回退行为。
- [x] 2. 移动实现与测试，按用途拆分混合 import，Scope 使用 type-only import。请求和存储不得从应用层取状态。禁止让 Vite 或 Electron 主进程间接加载 window、React 或 UI 模块。
- [x] 3. 验证步骤 1 和 P2 阶段检查。确认 `expect(sent.headers.get('X-Expected-User-Id')).toBe('A')`，公共请求清除该头；401 或身份变化 409 触发复核，业务冲突不触发。保留存储按服务和用户隔离、同账号跨 epoch 恢复的行为。
- [x] 4. 提交 `refactor(web): 分离工作区请求与本地存储模块`。

## 收尾验收

### Task 14：更新架构导航并验证 Web 与桌面端

**文件：** `README.md` 的项目架构、代码入口和请求流程。对照 `W/routes/__root.tsx`、`W/app/workspace/workspace-gate.tsx`、`W/components/workspace/workspace-scope.tsx`、`V/conversations-provider.tsx`、`C/runtime/chat-transport.ts`。验收脚本为 `apps/agent/tests/smoke/client.smoke.mjs`。

**接口：** 文档说明 Session、WorkspaceScope 和 ConversationsContext 的职责以及新增页面应依赖的入口。保留现有开发命令、API 和用户操作方式。

- [x] 1. 更新 README 的 Web 导航与链接，说明从路由、工作区到聊天运行时的阅读顺序。按最终源码复核示例，检查 `git diff --name-status`，不得带入生成物、凭据和无关修改。
- [x] 2. 重做 Task 2 的依赖检查。逐条复核 `W/{components,hooks,lib}` 没有业务依赖，`F` 不导入 app 或 routes。核对迁移前后测试套件，没有因过滤路径变更而漏跑。
- [x] 3. 从根目录依次执行以下命令。要求类型和构建无错误、测试无失败、格式及差异检查通过。
  ```bash
  pnpm test:web
  pnpm typecheck
  pnpm test
  pnpm --filter web build
  pnpm exec prettier --check README.md
  git diff --check
  ```
- [x] 4. 在有图形会话的 Mac 上检查 Docker、Chromium、Electron 以及 3101、3102 端口。运行 `pnpm db:test:up`，确认测试 PostgreSQL 映射到 127.0.0.1:5433；执行 `pnpm --filter agent smoke:client`。只用测试库与合成供应商，不读取开发密钥。核对终端输出的 Client smoke evidence 目录中 result.json 的 status 为 passed，检查两端截图和场景记录。仅当本次启动了原本停止的测试库时，在结束后执行 `pnpm db:test:down`。
- [x] 5. 对照规格逐项记录 P0、P1、P2 的结果。对脚本未覆盖的滚动、编辑重发、知识文档保存与账号切换场景，用隔离环境补充交互验证。若受环境阻塞，列出失败命令和未验证范围，不将其记为通过。遇到实际回归返回所属任务修复并复测。
- [x] 6. 提交 `docs(web): 更新工作区和聊天模块架构导航`。执行 `git status --short` 和 `git log --oneline` 核对任务提交及工作区，交付时报告验证结果与遗留风险，未经要求不推送。

## 执行与验收记录

2026-12-18 在当前工作区执行。基线为 72 个 Web 测试文件、590 个用例。迁移后原有用例保留，增加工作区范围、路径解码、草稿重试和运行名额释放共 5 个用例。

| 阶段 | 验收结果 |
| --- | --- |
| P0 工作区 | 私有页面直接读取工作区范围。检查别名、相对导入、动态导入与测试 mock，知识库、知识文档、设置均无聊天反向引用。 |
| P1 应用与会话 | 访客草稿、受保护路由、同账号编辑保留、切换账号、并发运行、模型更新、历史恢复和停止超时用例通过。 |
| P2 展示与公共能力 | 聊天组件、文档步骤与预览、设置、请求和存储测试通过。Vite 与 Electron 共用的服务地址入口保持不变。 |
| 全仓验证 | Web 595、Agent 201、Desktop 19，共 815 个用例通过。全仓类型检查、Web 构建、README 格式及差异检查通过。 |
| 双端冒烟 | 两组服务地址下通过 V1–V6，共记录 23 个场景。验证登录草稿、身份切换、流式停止、文档恢复与保存、断网恢复和 DMG 内容一致性。复用原本运行的 5433 测试库，临时业务库由脚本清理。 |

**执行说明**

- 保留单一工作区实例，拆出聊天内部共享的 `conversation-error.ts` 和 `message-file.aui.tsx`，避免跨组件循环依赖。路径解码边界直接用纯函数验证。
- 设置布局使用 HTTP 响应模拟，账号表单测试直接引用被测组件。路由集成覆盖保留在真实路由树测试中。
- 首次冒烟时，探针把登录前查询注册开关的 GET 请求误计为私人请求。仅在测试探针中排除精确路径 `GET /auth/registration-status`，保留首个私人请求归属断言。未修改服务端运行逻辑。
- 补跑变更文件的 ESLint，与基线对应源码对照，仍有 4 个错误和 3 个警告，涉及 Effect 中更新状态、异常原因和字号。构建保留 Vite 原生配置加载与分块体积提示。
- 长会话补测使用临时 Playwright 脚本。在 Web 和打包后的 Electron 中向上加载超过 50 条的历史、回到底部、停止流式生成后编辑重发，两个客户端各发出一次更新请求，回复后回到底部。
- **已知问题**。加载旧消息后，点击缩略轨第一轮会选中目标，但视口可能没有到达顶部。同一会话下，基线 `574972c` 和本次 Web 构建的首次点击均停在 `scrollTop = 596.5`，再次点击到达顶部。桌面端也观察到偏移，临时禁用平滑滚动后可到达顶部。该项已验证存在偏差，未作为定位通过处理，保留既有滚动实现。
