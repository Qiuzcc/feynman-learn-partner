# 常规写操作与乐观反馈实现计划

> **面向代理式工作者** 使用 superpowers:executing-plans 在当前工作区逐任务执行，按复选框记录进度。只执行已获授权的阶段。

**目标** 六类写操作接入 useMutation。收藏、置顶即时反馈，移动和三类重命名确认后生效，改名失败可原地重试。

**架构** 工作区 QueryClient 保存确认数据，Mutation Cache 提供待处理意图，组件在渲染时合并两者。Zustand 和 SDK 职责不变。编辑文本、弹窗、焦点和局部错误留在组件。

**技术栈** React、TypeScript、TanStack Query v5、Vitest、Testing Library、pnpm、Web、Electron。

**规格** [常规写操作与乐观反馈设计](../specs/2027-01-01-workspace-mutations-design.md)。待评审，以下为建议实施顺序。

## 全局约束

- 仓库根目录执行命令。K、C、B 分别指 `apps/web/src/features/knowledge-base/`、`apps/web/src/features/chat/conversations/`、`apps/web/src/features/chat/components/`。文件前缀按此展开。测试使用相同目录下的同名 .test.ts 或 .test.tsx。
- 三个阶段共用一个分支和一个 PR。开始实施时核对 git status，快进同步 main 后创建 `refactor/workspace-mutations`。先单独提交设计与计划，后续每项任务独立提交并同步勾选。只暂存任务文件，检查 git diff --cached --check 和暂存范围。不得夹带 AGENTS.md、路线图等无关改动。
- 不新增依赖、服务端接口、全局 CRUD 抽象、跨模块反向依赖、架构白名单或全局错误弹窗。沿用 workspaceFetch、Scope.signal 和原工作区 QueryClient，retry=false、networkMode='always'。无自动补发、离线重放、跨窗口协调或敏感载荷日志。列表搜索防抖 250 ms，非活跃列表 5 分钟回收。
- 写入用明确目标值。Hook 级回调负责缓存，调用处 await mutateAsync 控制本次交互。用 useMutationState 按键、ID 和 pending 派生状态。只允许同步防重保护，不另存用于渲染的 pending 副本。相同请求可复用执行中的 Promise，不同命令或目标冲突时明确拒绝，不排队、不假报成功。不同对象可并发。旧删除、保存等入口必须双向检查互斥。
- 切页不取消已提交写入。缓存回调绑定提交时的工作区和对象，Scope 终止后不重建客户端、不回写或提示。组件回调校验挂载、对象和提交代次。确认数据先合并再结束临时显示，核对失败不能把成功改为失败。超时先核对实际状态，禁止自动重试。禁止整份列表回滚。
- 每项任务先运行所列既有测试建立基线，再增加真实入口测试并用同一命令见红，记录具体失败。保留已有行为的测试应始终通过。实现后复跑至全绿。测试使用独立工作区、可控 Promise 和真实 QueryClient，不在测试内重写业务逻辑。直接 renderHook 时提供对应 WorkspaceScopeProvider 或显式传同一个 client。
- **每阶段验收** 依次运行 `pnpm --filter web test`、`pnpm --filter web typecheck`、`pnpm --filter web lint`、`pnpm --filter web build`、`VITE_BACKEND_BASE_URL=http://127.0.0.1:4111 pnpm --filter web build:desktop`，均须退出 0。Chrome 和 Electron 用隔离工作区、可控延迟和错误响应做阶段末实测。前两个阶段验收通过后在同一分支继续下一阶段。第三阶段验收通过后审查整个分支相对 main 的差异，向 main 创建一个 PR，按阶段汇总读写次数、平台、模拟范围、未覆盖项和回退方式。
- 若发生跨账号显示、重复写、覆盖已成功数据、正文草稿丢失或生成中断，阻止合入。整体回退时撤销该 PR 的合入变更。局部回退时先检查任务依赖，按依赖逆序撤销相关前端改动，不需要数据库迁移。只回退即时反馈时可先去掉展示层合并，保留已验证的请求与互斥逻辑。

## 审查重点

1. Task 1–3 检查列表与详情交错、访问权限、旧响应及正文草稿。只合并允许的字段。
2. Task 2、5 检查乱序成功和失败、跨筛选和分页。撤销一项不影响其他项。
3. Task 4–6 检查重复移动、移动清除置顶、两步操作部分成功与过期重试。
4. Task 3、7、8 检查失焦、键盘、自动标题、重名冲突与失败后保留输入。
5. 全阶段检查不同对象并发、同 ID 不同资源、页面释放、身份切换与写后核对失败。

## 文件与职责

| 模块 | 新增 | 修改与边界 |
| --- | --- | --- |
| 知识库 | K/document-metadata.ts 管理确认字段与读取代次，K/use-document-mutations.ts 管理写入、互斥与临时意图 | K/library-query.ts 维护摘要，K/knowledge-page.tsx、K/document-page.tsx 组合数据，K/document-list.tsx、K/document-toolbar.tsx、K/document-name-input.tsx 管理交互 |
| 会话组织 | C/organization-writes.ts 处理按资源互斥，C/sidebar-projection.ts 纯计算位置与计数 | C/use-organization-actions.ts 发起组织写入，C/sidebar-state.ts 维护确认快照，C/use-draft-conversation.ts 维护归档重试 |
| 侧栏与改名 | 不新建共享状态层 | C/conversations-provider.tsx、C/conversation-controls.ts、C/use-conversation-actions.ts 传递稳定动作和保护，B/conversation-list.tsx、B/conversation-sections.tsx、B/conversation-menu.tsx、B/folder-menu.tsx、B/organization-dialogs.tsx 消费状态 |

沿用 K/api.ts、C/api.ts、C/organization-api.ts 和 C/sidebar-query.ts 的接口与类型。组件使用模块动作，数据模块不导入 UI。只按任务增加相邻测试，无需扩大公开入口。

## 第一阶段 · 知识库

### Task 1：统一文档详情的确认字段

- [x] 扩展 K/document-page.test.tsx 与 K/knowledge-page.test.tsx。延迟 visit，在其间完成同一文档的改名或收藏。断言迟到读取不覆盖成功字段、其他字段可补齐、正文不被写回摘要。403/404 不展示旧详情。运行 `pnpm --filter web test document-page knowledge-page`。
- [x] 新建 K/document-metadata.ts。定义 Metadata 为 KnowledgeDocumentSummary 的 title、favorite、updatedAt，键 `['knowledge','document-meta',id]`。提供 `useDocumentMetadata(scope: Scope, id: string): Partial<Metadata> | undefined`，只订阅、无独立 GET，gcTime=300000。以 `beginVisit(scope: Scope, id: string): (data: Metadata) => void` 捕获各字段写入代次，返回函数只接收未被同期写入更新的字段。显式挑选字段，禁止缓存正文。
- [x] 提供 `confirmMetadata(scope: Scope, id: string, patch: Partial<Metadata>): void`，更新已有详情或正在读取的条目并调用 K/library-query.ts 的 reconcileLibrary 一次。K/document-page.tsx 在 visit 成功且当前身份有效后才展示元数据，移除重复字段写入，正文保存保留现有编辑生命周期。K/knowledge-page.tsx 现有成功入口也改走此函数。删除或不可访问时清除对应元数据，旧 visit 不得复活。
- [x] 复跑上述测试，核对 visit 次数不增加、切换账号与导出回归通过。提交 `refactor(knowledge): 统一文档元数据与读取修订`。

### Task 2：列表与详情共用收藏命令

- [x] 扩展 K/knowledge-page.test.tsx、K/document-page.test.tsx。挂起收藏后立即检查星标，取消收藏即移出收藏视图。A 失败 B 成功、同一事件循环双击、跨页面重复点击、与删除或正文保存冲突、退出后迟到结果均须覆盖。运行 `pnpm --filter web test knowledge-page document-page document-list`。
- [x] 新建 K/use-document-mutations.ts，提供 `useDocumentMutations(scope: Scope)`，返回 `favorite(id: string, value: boolean): Promise<void>`、`isPending(id: string): boolean`、`favoriteTarget(id: string): boolean | undefined`。键 `['knowledge','document','favorite']`。同步保护按工作区和文档 ID 覆盖收藏、现有改名、删除与保存，finally 仅释放本次占位。成功调用 Task 1 的 confirmMetadata，仅提交 favorite、updatedAt。
- [x] 修改 K/knowledge-page.tsx、K/document-page.tsx、K/document-list.tsx、K/document-toolbar.tsx。合并待处理目标，取消收藏移除最后一项时显示处理中，不闪现永久空态。收藏数随显示变化，全库篇数不变。未命中搜索条件不凭空插行。失败只移除自己的意图，权威结果已删除时不恢复。保留其他操作独立的忙碌状态。
- [x] 复跑上述测试，验证一次点击仅一次写入，写成功后 GET 失败仍显示成功状态。提交 `feat(knowledge): 统一文档收藏写入与即时反馈`。

### Task 3：文档重命名保留失败输入

- [x] 扩展 K/document-list.test.tsx、K/knowledge-page.test.tsx、K/document-page.test.tsx，覆盖 Enter 后失焦、中文输入法、Escape、空白、同名、失败后修改重试、编辑期间切行。运行 `pnpm --filter web test document-list knowledge-page document-page`。
- [x] 在 K/use-document-mutations.ts 增加 `rename(id: string, title: string): Promise<void>`，键 `['knowledge','document','rename']`。沿用 Task 2 的同文档保护，只经 confirmMetadata 合并 title、updatedAt。保留搜索核对和现有不可访问处理。
- [x] K/document-name-input.tsx、K/document-list.tsx、K/document-toolbar.tsx 与两个页面将提交回调改为可等待的结果。编辑器以 ID 绑定，提交时保留文本、禁止重复请求，其他入口只显示确认名称。失败留在编辑态并允许修改或取消，不抢焦点、不因再次失焦自动重发。成功或取消才关闭，主动离开后不恢复旧编辑器。
- [x] 复跑上述测试并执行每阶段验收。两端实测收藏筛选最后一行失败恢复、从列表进入详情、改名后搜索结果变化与重试。提交 `feat(knowledge): 统一文档重命名并保留失败输入`。

## 第二阶段 · 会话置顶与移动

### Task 4：统一组织写入与移动互斥

- [x] 扩展 C/use-organization-actions.test.ts、C/conversations-provider.test.tsx。重复移至同一目标只发一次，移至不同目标、置顶后移动、移动时改名或删除均不能复用错误的成功结果。不同 ID 可并发。运行 `pnpm --filter web test use-organization-actions conversations-provider use-sidebar-pages`。
- [x] 新建 C/organization-writes.ts，提供 `runExclusive<T>(scope: Scope, resource: 'thread' | 'folder', id: string, operation: string, work: () => Promise<T>): Promise<T>`。按 Scope、资源类型和 ID 同步保护，operation 包含动作及目标。仅完全相同的调用复用 Promise，冲突拒绝，结束清理。取代原先只按 ID 复用任意 Promise 的行为。保留新建文件夹的独立保护。区分 isPending(id) 的会话查询和 isFolderPending(id) 的文件夹查询，同步调整 B/folder-menu.tsx 及其测试和相关夹具。用 C/conversation-controls.ts、C/conversations-provider.tsx 将同一规则接到 C/use-conversation-actions.ts 的既有改名和删除入口，保留删除先停止并等待。
- [x] C/use-organization-actions.ts 接入 `['chat','thread','move']`，保留 `move(id: string, folderId: string | null): Promise<void>`。调用 organizeConversation 一次，action 为 move，不追加取消置顶。成功前不改位置，成功后合并最新行并使用 C/sidebar-state.ts 的 applyRow 一次，核对去重后的源、目标非置顶分页。传入 null 目标表示日期分组。404/409 核对，超时不自动重发。保留原菜单错误与成功定位行为。
- [x] 复跑上述测试，验证 A→B、移回日期分组、已置顶移回原文件夹、目标被删、旧分页迟到。提交 `refactor(chat): 统一会话移动写入与冲突保护`。

### Task 5：置顶即时反馈与分页一致性

- [x] 扩展 C/use-sidebar-pages.test.ts、C/use-organization-actions.test.ts、B/conversation-section.test.tsx。为后者的 List 测试入口接入 useOrganizationActions 和相同的工作区，执行真实菜单操作。挂起请求检查两个分组的位置、计数和只出现一次。测试并发一成一败、目标页未加载、刷新已含目标状态与行被删除。运行 `pnpm --filter web test use-sidebar-pages use-organization-actions conversation-section conversation-list`。
- [x] 从 C/sidebar-state.ts 提取 C/sidebar-projection.ts 的纯行移位计算，提供 `projectPins(state: SidebarState, intents: readonly {id: string; pinned: boolean}[]): SidebarState`。按提交顺序从最新确认快照派生，复制受影响 Map 与数组。按 ID 去重，已删除跳过。置顶移到顶部，取消按原分组及 updatedAt、ID 倒序。count 只计未置顶，totalCount 计归属。临时计算不推进 revision、不改游标、不触发加载。
- [x] C/use-organization-actions.ts 接入 `['chat','thread','pin']`，保留 `pin(id: string, pinned: boolean): Promise<void>`。与移动共用 Task 4 保护，派生待处理意图和 isPending。成功使用服务端组织字段，保留最新标题、模型和预览。失败移除本次意图。B/conversation-list.tsx、B/conversation-sections.tsx、B/conversation-menu.tsx 统一消费投影，不能把投影传回 snapshot。未加载页保留临时行并沿用原加载规则，成功才执行定位。
- [x] 复跑上述测试，断言路由、选中态、运行中消息不因行移位变化。提交 `feat(chat): 为会话置顶与取消置顶提供即时反馈`。

### Task 6：创建后移动与手动重试

- [ ] 在 B/conversation-section.test.tsx 和 C/conversations-provider.test.tsx 测试创建成功但移动失败、第二次重试、失败后另选目标、目标 404、草稿生成中切换。运行 `pnpm --filter web test conversation-section conversations-provider chat-runtime-integration`。
- [ ] B/conversation-menu.tsx 只在创建成功后调用 Task 4 的 move。保留部分成功提示及已创建的文件夹 ID。C/use-draft-conversation.ts 在正式会话创建后用正式 ID 异步归档，首条消息无需等待。C/conversations-provider.tsx 在 useDraftConversation 外组合向菜单暴露的 move，成功时调用 C/use-draft-conversation.ts 追加的 clearFailedMove(id: string): void，草稿内部仍使用原组织动作。菜单本地重试在成功或目标失效后清除。按会话和目标检查有效性，404、成功、工作区退出清理失效入口，旧回调不覆盖新目标。
- [ ] 复跑上述测试并执行每阶段验收。两端确认重试只多一次移动、零次重复创建或首条消息。实测慢分页下从置顶 A 移至 B，A 总数减一、可见数不变，B 两项各加一，生成继续。提交 `fix(chat): 统一创建后归档与移动重试`。

## 第三阶段 · 会话与文件夹重命名

### Task 7：会话标题确认与修订保护

- [ ] 扩展 B/conversation-list.test.tsx、C/conversations-provider.test.tsx。测试重复提交、失败后保留文本、切换编辑行、自动标题先返回及旧改名响应迟到。运行 `pnpm --filter web test conversation-list conversations-provider use-organization-actions`。
- [ ] C/use-conversation-actions.ts 接入 `['chat','thread','rename']`，沿用 Task 4 互斥及 `rename(threadId: string, title: string): Promise<boolean>`。保留 C/use-conversation-list.ts 的 nextTitleRevision、isCurrentTitleRevision 与 reordered 规则。成功只将确认标题及相关时间、标题类型合入最新行，不覆盖置顶、文件夹和模型。保留原有自动标题优先级与旧版侧栏路径。
- [ ] B/conversation-list.tsx 保留表单提交及取消。空白、未变更不写，同会话待处理时阻止新写。失败保留输入，成功仅关闭发起时的编辑器。复跑上述测试。提交 `refactor(chat): 统一会话重命名并保护标题修订`。

### Task 8：文件夹重命名与最终验收

- [ ] 扩展 B/folder-menu.test.tsx、B/organization-dialogs.test.tsx、C/use-organization-actions.test.ts、C/use-sidebar-pages.test.ts。测试重复提交、重名 409 后修改重试、404、删除互斥、改名期间计数变化与旧快照返回。运行 `pnpm --filter web test folder-menu organization-dialogs use-organization-actions use-sidebar-pages`。
- [ ] C/use-organization-actions.ts 使用 `['chat','folder','rename']`，保留 `renameFolder(id: string, name: string): Promise<void>`。与现有 removeFolder 按 folder ID 共用 Task 4 保护，使用 isFolderPending(id)，相同 ID 的会话不受影响。C/sidebar-state.ts 增加 `applyFolderName(id: string, name: string): void`，只用返回名称更新仍存在的文件夹，推进快照版本并核对，保留最新计数、展开与分页。B/folder-menu.tsx、B/organization-dialogs.tsx 保持弹窗确认、长度校验和重名可重试，失去权限或目标消失时退出。
- [ ] 复跑上述测试并执行每阶段验收。两端实测三种改名不抢焦点，409 无自动重试，成功后刷新失败仍显示新名。检查全部六个命令，记录每项写请求数、旧身份迟到响应及实际回退范围。提交 `refactor(chat): 统一文件夹重命名并保留失败输入`。
