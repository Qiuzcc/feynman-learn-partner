# 知识文档生成期间禁发与放弃生成 实现计划

> **面向代理式工作者**　后续获准执行时使用 superpowers:executing-plans，在当前工作区 Inline Execution。用复选框跟踪任务。本次只编写文档，不执行计划。

**目标**　生成工作流未结束时允许编辑聊天草稿，禁用发送按钮和当前会话的「生成知识文档」slash 命令。放弃时保护编辑草稿，停止任务后及时恢复发送。

**架构**　Agent 以 PostgreSQL 登记记录决定是否允许新消息，以 Mastra 执行锁串行化会话写入。Web 由知识文档上下文维护操作和草稿，聊天功能将发送限制传给通用 UI。复用现有 API、存储和工作区隔离，不引入新依赖。

**技术栈**　TypeScript、Hono、Mastra、Drizzle、PostgreSQL、React、assistant-ui、Vitest、Node Test Runner。

**规格**　[知识文档生成期间禁发与放弃生成](../specs/2026-12-18-knowledge-doc-cancel-design.md)

## 全局约束

- 路径和命令相对仓库根目录。沿用仓库锁定的版本。实施时先读根目录和 Web 的 AGENTS.md、Web 架构文档。各任务验证通过后仅提交该任务的文件。
- 保持已有依赖方向 `chat → knowledge-doc`。通用 `components/assistant-ui` 只接受普通属性或回调，不导入业务模块或契约。无计划中的 L3 改动。若需改变依赖白名单、引入新业务模块或持久化表，先重新评审。
- 按当前用户、会话、任务隔离读写。Web 额外校验 Scope、请求代次及草稿阶段。保留 800 ms 自动保存、1,500 ms 活跃轮询和 120,000 ms 疑似中断提示。只在收到终态后解除对应限制。
- 工作流只限制消息提交。输入框保持可编辑，允许输入、粘贴、删除、换行及输入 `/` 打开菜单。禁止绕过按钮发送、排队或在解锁时自动发送。取消生成仅清理文档草稿，保留聊天草稿。未配置模型等独立限制维持原行为。
- `/ 生成知识文档`（`knowledge-doc`）从首次启动预检开始禁用，直到核实当前会话无未结束任务。菜单中的命令保持可见、置灰且不可选。覆盖启动入口防重复和服务端互斥。保留无锚点时的原有禁用条件。
- 使用 `knowledge_runs.status` 现有文本列。活动状态为 `running | suspended | cancelling`，终态为 `completed | failed | cancelled`。对外沿用 `success` 表示 `completed`。不改动生成提示词、历史消息结构、已保存文档或观测数据。
- 集成测试只用 `pnpm db:test:up` 的独立 5433 测试实例，沿用 `tests/helpers/postgres.ts` 的容器检查和模拟模型。以下各任务中的命令与结果均为执行时的验证要求。

## 审查重点

1. 刚输入或删空内容就放弃，应触发确认；选择继续编辑后，自动保存仍有效。
2. 用户切回旧会话或请求乱序返回，旧快照不得复活已放弃任务或清除另一份草稿。
3. 第二窗口在等待确认期间发送、编辑重发或启动同一工作流，服务端应拒绝且不改写历史。
4. 实例 A 正在生成，实例 B 发起放弃，停止应到达持有执行锁的实例。断线、重启后仍能收尾。
5. 放弃与保存同时发生时，只有先取得登记行并完成合法状态转换的一方生效。

## 文件与职责

| 文件范围 | 修改目的 |
| --- | --- |
| `packages/contracts/src/knowledge-doc-runs.ts` | 公开正在放弃与已放弃两种状态 |
| `apps/agent/src/services/document/{documents,workflow}.ts`、`apps/agent/src/api/routes/workflows.ts` | 登记行并发控制、运行中断、草稿清理、取消接口 |
| `apps/agent/src/services/conversation/memory.ts`、`apps/agent/src/api/routes/chat.ts` | 复用现有删除会话前的活动任务检查，保护发送和消息替换 |
| `apps/web/src/features/knowledge-doc/` | API、轮询、编辑草稿、卡片与侧面板 |
| `apps/web/src/features/chat/`、`apps/web/src/components/assistant-ui/elements/` | 会话禁发、通用发送控件、编辑提交与面板入口 |
| `apps/agent/tests/integration/api/`、Web 同目录测试、`apps/agent/tests/smoke/client.smoke.mjs` | 双实例、组件和真实客户端回归 |

下文 Agent 源码路径相对 `apps/agent/src/`，Web 源码与同目录测试路径相对 `apps/web/src/`。每个任务先运行新增用例确认能暴露旧行为，再改产品代码。

---

### Task 1：持久化放弃请求并停止指定任务

**文件**　修改共享契约 `packages/contracts/src/knowledge-doc-runs.ts`、Agent 的 `services/document/documents.ts`、`services/document/workflow.ts`、`api/routes/workflows.ts` 和 `apps/agent/tests/integration/api/workflow.integration.ts`。

**接口**　扩展 `KnowledgeDocRun.status` 增加 `'cancelling' | 'cancelled'`。在 `workflowFor` 返回 `cancel(runId: string, discardDraft: boolean): Promise<KnowledgeDocRun>`。新增 `POST /knowledge-docs/runs/:runId/cancel`，严格校验 `{ discardDraft: boolean }`，返回 `{ run }`。未结束 202，终态 200。沿用身份校验与错误响应格式。

- [x] 在现有双实例用例中加入 `cancel suspended draft` 和 `cancel running across instances` 两组场景。断言他人请求为 404；有编辑而未确认时为 409 且 `code === 'DRAFT_CONFIRMATION_REQUIRED'`；确认后 `run.status === 'cancelled'`、`run.draft === null`、锚点不变，重复取消幂等，旧 resume 和 PATCH draft 均为 409。用模拟模型的 gate 卡住生成，从另一实例取消，要求在主动放开 gate 之前观察到执行停止及会话可发。
- [x] 增加 `save wins`、`cancel wins`、`restart during cancellation` 三组断言。分别检查保留已入库文档、迟到写入被拒绝、重启后收敛到已放弃。直接读取线程元数据确认只清除了匹配 runId 的草稿。
- [x] 运行 `pnpm --filter agent exec node --import tsx --test tests/integration/api/workflow.integration.ts`。先确认合法请求因缺少接口失败。
- [x] 在 DocumentStore 添加 `requestCancellation(runId: string, expectedStatus: 'running' | 'suspended'): Promise<RunRecord>`，用所属用户、任务 ID 和期望状态做条件更新。状态已变化则重读，不能覆盖已保存或其他终态。让 `updateRun`、`save` 和恢复入口拒绝从 cancelling 覆写到运行、失败或成功。已有取消终态保护继续生效。
- [x] 在 `workflow.ts` 实现取消。先调用 `registration` 和 `ownedThread`。等待确认时在 `withExecution` 内重读任务、检查匹配的编辑草稿，必要时返回确认错误。未编辑的原文不触发弹框。审批恢复时处理已消费的上阶段草稿，防止进入下一阶段后误判。草稿写入在锁内同时检查登记状态与 Mastra 暂停步骤。
- [x] 正在运行时，使用条件更新先写入 cancelling，避免等待已被占用的会话锁。若已变为 suspended 则重新走草稿检查。持有者在 `executeRun` 启动前及执行期间检查本 run 的取消请求，建议每 500 ms 单次串行检查，复用 `withRunFence` 下的 `run.cancel()` 和现有 abortSignal。停止检查器并释放执行权，防止延迟回调取消下一轮。
- [x] 提取 `finishCancellation(run: RunRecord, execution: Execution): Promise<void>`。在会话执行权内清匹配草稿、清 suspendedStep 并写 cancelled。正常返回、异常退出、启动时 `reconcile` 和重复取消均可幂等收尾。对无持有者的 cancelling 主动尝试获得执行权完成清理；仍忙则维持 202。若执行者在受理后退出，客户端在持续收到 cancelling 时按退避间隔重发同一幂等取消请求，触发接管和清理，避免依赖服务重启。已受理的取消不能因调用方断开而丢失。
- [x] `get/list` 以登记状态优先，取消态不再落回旧 Mastra 快照。已放弃返回原 ID、锚点及空步骤，stage、内容、标题、草稿、结果和错误为 null。提交保存先成功时始终返回保存结果。补充路由校验、错误码及响应。
- [x] 重跑上述集成测试、`pnpm --filter agent typecheck` 和 `pnpm --filter @feynman-learn-partner/contracts typecheck`，确认退出码均为 0。
- [x] 提交 `feat(agent): 支持放弃知识文档生成并清理对应草稿`。

### Task 2：阻止未结束工作流期间的聊天写入和重复生成

**文件**　Agent 的 `services/conversation/memory.ts`、`api/routes/chat.ts`、`services/document/workflow.ts`、`apps/agent/tests/integration/api/workflow.integration.ts`。

**接口**　从 `memoryFor` 暴露 `assertNoActiveKnowledgeRun(owner: Owner, threadId: string): Promise<void>`，复用 `assertDeletable` 的查询，保留原删除调用方契约。命中活动记录时抛出 `MemoryError(409, 'Conversation has an active knowledge run')`。

- [x] 新增 `blocks writes while awaiting either review`。在等待大纲和正文确认时，实例 B 发送普通消息、带 replaceFromMessageId 的请求及启动第二个任务，均断言 `status === 409`。请求前后对比有序消息 ID 和正文，确认不变。另一会话应返回 200。
- [x] 新增 `allows only one concurrent start per thread`。从两个实例对同一空闲且有历史消息的会话并发 POST `/knowledge-docs/runs`，断言排序后的响应码为 `[201, 409]`，查询列表只有一个新增 runId。进入 cancelling 后也拒绝第二次启动。
- [x] 新增 `unlocks after terminal states`，检查成功、失败和放弃后可发，仍有一个历史活动任务时仍禁发。运行 `pnpm --filter agent exec node --import tsx --test tests/integration/api/workflow.integration.ts`，确认旧逻辑会在暂停期间放行。
- [x] 在 `streamChat` 的 `withExecution` 内、替换消息和写入标题之前调用检查。工作流 `start` 在同一会话锁内、读取历史及登记前检查。不要把此限制加到所有 `withExecution` 调用，避免禁用草稿保存、确认或放弃。
- [x] 运行 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/{workflow,chat,conversations}.integration.ts`，确认正常发送、恢复、删除与新场景均通过。
- [x] 提交 `fix(agent): 在知识文档工作流结束前保护会话消息`。

### Task 3：同步任务状态并隔离过期请求

**文件**　Web 的 `features/knowledge-doc/api.ts`、`use-knowledge-doc-run.ts`，以及同目录的 `api.test.ts`、`use-knowledge-doc-run.test.ts`、`workspace-run.test.tsx`。

**接口**　`runApi(scope).cancelKnowledgeDocRun(runId: string, discardDraft: boolean, fetchImpl?: typeof fetch): Promise<KnowledgeDocRun>`。Hook 新增 `cancel(runId: string, discardDraft: boolean): Promise<KnowledgeDocRun | null>`、`starting: boolean` 与 `cancelling: boolean`。需要确认时向调用者传递 `ConversationApiError.code`，其他错误写入现有 error，切换作用域后返回 null。

- [x] 添加 `encodes cancellation and forwards draft consent`，断言编码后的路径、POST 请求体及 200、202、409 三类响应。添加 `ignores stale poll after cancellation`、`keeps history ordered while selecting active run` 和 `ignores completion after scope change`。用 deferred 让旧轮询最后返回，断言 `run.status === 'cancelled'`，不会覆盖新会话。
- [x] 将原先超时后直接再启动的测试改为断言 `expect(apiMocks.startKnowledgeDocRun).not.toHaveBeenCalled()`。保留失败后可重试的覆盖。运行 `pnpm --filter web exec vitest run src/features/knowledge-doc`，确认缺少取消能力和活动任务保护。
- [x] 复用 `workspaceFetch` 和 `request` 实现客户端。保持 runs 按创建时间倒序，选取首个活动任务作为 run，无活动任务时回退到最新历史记录。刷新、轮询、确认、草稿和取消均按 runId 更新，移除固定写入 runs[0] 的假设。
- [x] 从发起启动请求起置 starting，防止双击。启动响应丢失时重新列举现有任务。正在放弃时阻止重复操作；收到 202 后沿用活跃轮询直至终态。窗口重新聚焦时刷新列表，等待确认期间每 5 秒核对一次任务状态以感知其他窗口的放弃。连续 5 秒仍在 cancelling 时重发同一取消请求，间隔依次为 5、10、20 秒，之后保持 20 秒，收到终态即停止。使用当前 Scope、threadId、runId 和请求代次过滤过期响应，切换或卸载时停止定时器。
- [x] 为轮询中断、无响应后重查、旧历史任务仍活动、窗口重新聚焦和身份切换补测试。重跑模块测试及 `pnpm --filter web typecheck`，确认通过。
- [x] 提交 `feat(web): 同步知识文档放弃状态并隔离过期响应`。

### Task 4：接入草稿确认、卡片和右侧面板

**文件**　Web 的 `features/knowledge-doc/knowledge-doc-context.tsx`、`knowledge-doc-exchange.tsx`、`knowledge-doc-panel.tsx` 及各自的 `.test.tsx`。检查 `features/chat/pages/chat-page.tsx`、`chat-page.test.tsx` 的面板入口。新增 `features/knowledge-doc/knowledge-doc-cancel-dialog.tsx`，复用 `components/ui/dialog`。

**接口**　`KnowledgeDocContextValue` 增加 `blocksSend: boolean`、`cancelling: boolean` 和 `requestCancel(): void`。卡片增加 `onCancel: () => void` 与 `cancelling: boolean`。面板与卡片调用同一入口。Provider 只挂载一个确认框，确认目标绑定当前 Scope、threadId、runId 和阶段。

- [ ] 编写 `asks before discarding edited content` 覆盖编辑不足 800 ms、删空、已保存草稿、仅打开原文、继续编辑、Esc 和服务端要求确认。断言未编辑时只发一次 false，确认后只发一次 true，继续编辑时取消请求为零且自动保存仍执行。
- [ ] 编写 `preserves draft on cancellation failure`、`renders a terminal cancelled record at its anchor` 和 `offers cancellation without a visible anchor`。验证错误可重试、放弃后无确认或重试按钮、面板无编辑器、原锚点不变、历史卡片不能操作新任务。运行 `pnpm --filter web exec vitest run src/features/knowledge-doc src/features/chat/pages/chat-page.test.tsx`，预期缺少放弃入口。
- [ ] 在 Provider 以当前阶段原文、匹配的本地 editorDraft 和服务端 draft 判断是否有编辑。点击放弃时如有编辑先弹出规格中的确认框。继续编辑不清定时器，真正提交时暂停该任务的定时写入并串行处理在途保存。请求失败保留编辑，重新安排未落盘保存；确认已放弃后清理匹配草稿。切换会话或阶段后关闭旧弹窗。
- [ ] 卡片与面板实现规格状态表。超时仅提供刷新和放弃。对 cancelling 和 cancelled 提前分支，避免空步骤被回退为「生成大纲中」。按上下文选中的 runId 判断可操作卡片，不改变 `selectAnchoredRuns` 的锚点和排序。锚点不可见时仍可经顶部按钮打开面板。
- [ ] 在 `knowledge-doc-context.test.tsx` 中延迟列表和创建响应，同一轮连续调用两次 `startOrOpen`，验证 `expect(apiMocks.startKnowledgeDocRun).toHaveBeenCalledTimes(1)`。覆盖列表首项已结束但旧任务仍在等待确认、收到 409 后重新读取任务、预检失败及切换会话后重试。
- [ ] 在 Provider 的 `startOrOpen` 首个 await 前同步标记本会话正在预检，拦截重复调用。检查完整任务列表，任何活动任务均不得新建。将预检、创建和首个快照加载连续纳入 blocksSend，避免状态切换的空档。创建冲突或响应丢失时先重新查询，不自动补发创建请求。标记按 Scope 和会话清理，旧请求的 finally 不得解除新会话的限制。
- [ ] 从启动预检开始到任务结束派生 blocksSend。仅在有 threadId 且首次加载期间暂缓发送。初次读取失败时显示重载入口，由服务端继续保护写入；已知活动任务的刷新失败则保留原限制。保留已有正文预览、确认保存和失败重试。重跑本任务测试及 `pnpm --filter web typecheck`，确认通过。
- [ ] 提交 `feat(web): 支持从知识文档卡片和面板放弃生成`。

### Task 5：保留聊天输入，禁用发送和生成文档的 slash 命令

**文件**　Web 的 `features/chat/components/assistant.tsx`、同目录的 `assistant.test.tsx`、`assistant.slash.test.tsx`、`features/chat/runtime/chat-runtime-integration.test.tsx`、`components/assistant-ui/elements/{thread.aui.tsx,thread-actions-context.ts,composer.aui.tsx,edit-composer.aui.tsx,thread-actions.test.tsx,test/thread-harness.tsx}`。更新 `apps/agent/tests/smoke/client.smoke.mjs` 的 documentFlow 和 `apps/web/ARCHITECTURE.md` 的协作说明。

**接口**　在 `ThreadProps` 新增 `canEditInput?: boolean`，默认取 `canSend` 以兼容原调用方，经 ThreadRoot 传给 Composer。沿用 `canSend`、`sendDisabledReason` 和 `ThreadActions.editableMessageId`。在通用操作上下文透传 `canSend?: boolean` 给已打开的编辑器。只在 Assistant 层判断 `knowledgeDoc.threadId === threadId && knowledgeDoc.blocksSend`。

- [ ] 在 `assistant.test.tsx` 断言当前会话预检、生成、等待确认、保存、超时和正在放弃期间 `actions.slashCommand.disabled === true`。保存、失败或放弃后恢复原条件，另一个会话不受影响。无锚点时仍禁用。
- [ ] 在 `assistant.slash.test.tsx` 验证工作流期间输入 `/` 仍能打开菜单，「生成知识文档」可见且置灰。覆盖菜单打开前后工作流状态发生变化，确认鼠标或 Enter 都不能执行禁用命令，断言没有额外创建请求、面板打开或重复卡片。更新原来要求生成时仍可编辑上一条消息的断言，保留锚点顺序检查。确认终态后再次用命令可成功创建新任务。
- [ ] 编写 `blocks only the source thread`、`blocks an already open edit`、`restores earlier send restrictions`。用 ThreadHarness 注入 canEditInput、canSend 和 sendDisabledReason，覆盖输入回车、发送按钮、建议消息、继续生成、已打开编辑器提交和 slash 重入。断言请求数为零、原聊天草稿保留、切换到无任务会话可用，结束后模型限制仍生效。
- [ ] 新增 `keeps a writable draft without submitting or queuing it`。断言 `expect(input).toBeEnabled()` 和 `expect(sendButton).toBeDisabled()`，输入多行消息并粘贴、删改，验证 Enter 换行、输入法确认、Ctrl/Cmd+Enter 及直接提交表单均未发送。分别模拟工作流成功、失败、放弃，验证输入值保留、未自动补发，用户主动发送后仅发一次。
- [ ] 运行 `pnpm --filter web exec vitest run src/features/chat/components/assistant.test.tsx src/features/chat/components/assistant.slash.test.tsx src/features/chat/runtime/chat-runtime-integration.test.tsx src/components/assistant-ui/elements/thread-actions.test.tsx`，确认现有控件尚未读取工作流禁发状态。
- [ ] 在 Assistant 将本会话的工作流限制记为 `workflowBlocked`，设置 `slashCommand.disabled = !commandAnchorId || workflowBlocked`，并更新 useMemo 依赖和 onExecute 守卫。复用 `components/assistant-ui/elements/slash-command.aui.tsx` 已有的禁用样式和执行检查。禁用时不调用 startOrOpen，不依赖输入框禁用来间接阻止命令。
- [ ] Assistant 根据原有输入限制设置 `canEditInput = !sendDisabledReason`，再计算 `canSend = canEditInput && !workflowBlocked`。仅受工作流限制时使用规格中的占位提示和发送按钮提示。保留原工具状态及其他禁用原因，不增加提示行。
- [ ] 在 Composer 将 `ComposerPrimitive.Input` 的 `disabled={!canSend}` 改为 `disabled={!canEditInput}`。禁发时使用 `submitMode="none"`，放行普通换行、输入法和菜单键盘操作。发送按钮仍按 canSend 禁用，在表单提交进入运行时之前拦截禁发请求，不清空、不缓存待发操作。Thread 将最终 canSend 传给编辑提交入口，保留取消编辑操作。更新架构说明中的状态归属。
- [ ] 修改 documentFlow，等待确认后再次输入 `/`，断言菜单可打开且命令可见、置灰。退出菜单后由卡片重新打开面板，检查禁发、任务唯一、锚点和刷新恢复，保留原保存成功用例。另用独立会话覆盖无草稿一键放弃、编辑后继续编辑及确认放弃。在放弃前先写好聊天草稿，放弃后核对原文保留且尚未发送，手动发送并验证得到回复。刷新后核对已放弃记录。
- [ ] 重跑本任务组件用例。依次运行 `pnpm typecheck`、`pnpm --filter web lint`、`pnpm --filter web test`、`pnpm --filter agent test`、`pnpm --filter agent test:backend`、`pnpm --filter agent smoke:client` 和 `git diff --check`。预期无新增错误，Web 和桌面两条路径均能在放弃后继续聊天。如环境缺少测试数据库或桌面运行条件，记录未验证路径。
- [ ] 提交 `fix(chat): 知识文档工作流未结束时禁用当前会话发送`。
