# 对话回答过程与联网检索展示实现计划

> **面向代理式工作者：** 使用 superpowers:executing-plans，在当前工作区以 Inline Execution 逐任务执行。步骤使用复选框（`- [ ]`）跟踪。

**目标：** 将连续思考与工具调用收进一个过程组，提供三行思考预览、搜索与阅读专属展示、其他工具详情及历史消息兼容。

**架构：** 复用 MessagePrimitive.GroupedParts 和 ThreadComponents。共享层管理布局与交互，并以标准属性展示搜索、阅读及来源。聊天层适配工具数据和状态，注入摘要与工具分派组件。所有统计从当前组的消息片段派生。

**技术栈：** 项目现有 React、TypeScript、assistant-ui、AI SDK、Tailwind、Vitest 和 Testing Library。

**规格：** [设计文档](../specs/2026-12-21-chat-response-process-design.md) · [五场景原型](../prototypes/2026-12-21-web-search.html)

## 执行记录

五项代码任务已在 `feat/tmp` 分别提交，依次为 `23f9091`、`7dc5173`、`1dbd33f`、`b1dbd02`、`fba8d62`。Web 全量 982 个测试通过，依赖检查、类型检查、Lint 和生产构建通过。

- 使用合成的 UIMessage 与受控传输验证实际 SDK 转换、停止生成、流中断和历史初始化。浏览器通过已有的 Vite 服务挂载真实消息组件，验证五种场景、展开和收起、明暗主题及桌面与 375、320 px 布局。未连接线上搜索服务或读取用户真实会话。
- SDK 会把无结果的服务端网页调用归入待处理状态。流结束后，只有缺少审批和恢复操作的网页调用才按中断展示。若未来网页工具支持客户端执行，需复核这条规则。

## 全局约束

- 阅读根目录 AGENTS.md、apps/web/AGENTS.md 与 apps/web/ARCHITECTURE.md 的 chat 内部边界。下文 E 代表 `apps/web/src/components/assistant-ui/elements/`，C 代表 `apps/web/src/features/chat/components/`。命令在仓库根目录执行。
- E 只依赖 assistant-ui 模块内部、第三方库、components/ui、lib/utils 的 cn。C 经 E/thread.aui.tsx 的 ThreadComponents 注入业务组件，不引用 chat/runtime。沿用现有版本和依赖方向，不修改依赖检查规则。
- WebSource、WebSearchProps、WebFetchProps 由 E 中对应展示文件导出，C 按需导入。三个网页展示文件只接收标准属性，不读取聊天上下文，不识别工具名，不接收 ToolCallMessagePartComponent 的原始参数或结果。工具识别、状态转换、摘要与兜底分派属于 C。
- 不改 Agent、传输协议、运行时、数据库、消息存储、正文或工具执行。不新增依赖、全局状态、笔记工具或原型控制条。发现需要新增架构边界时先记录证据及影响，单独决策。
- 保留已注册 UI、standalone、TaskGroup、ToolGroup、ReasoningGroup、ToolFallback 与审批交互。按片段原序，正文隔开两组。思考块始终显示原始纯文本，展开和收起只改变可见行数。回答正文继续渲染 Markdown。默认预览 3 行思考、2 条搜索结果、最多 3 个来源图标。统计只取当前组，失败和中断单列，缺可靠时间不显示秒数。
- 每项先红后绿，验证后仅暂存本任务文件，检查 `git diff --cached --check` 和暂存差异，再单独提交。不要带入其他工作区改动。若原型和文档仍未跟踪，实施前确认交付范围，避免误入代码提交。

## 审查重点

- 搜索调用成功后仍等待下一段思考，分组不能闪烁或重置手动选择（Task 2）。
- 历史数据缺 timing、工具名称有差异、前一步失败后一步成功，摘要仍准确（Task 1、5）。
- 长思考追加内容或改变宽度后，三行阈值准确，收起不丢阅读位置（Task 3）。
- 专属渲染不能覆盖审批、嵌套任务和已注册 UI，未知工具仍能查看参数和结果（Task 2、4）。
- 缺标题、损坏的图标、不安全链接和畸形结果不破坏当前消息或后续正文（Task 4、5）。

## 文件与职责

| 文件                                                                                                       | 变更                                             |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| E/web-source.aui.tsx                                                                                       | 定义 WebSource，提供来源行和图标列表             |
| E/web-search.aui.tsx、E/web-fetch.aui.tsx                                                                  | 接受标准属性，展示搜索结果和已阅读页面           |
| E/thread-components-context.ts、E/assistant-message.aui.tsx                                                | 增加可选插槽、分组分支和优先级                   |
| E/chain-of-thought.aui.tsx、E/reasoning-step.aui.tsx                                                       | 通用过程容器与纯文本思考块                       |
| C/web-tool.ts、C/chain-of-thought-summary.ts                                                               | 识别工具、适配状态和来源、计算摘要               |
| C/chat-process.tsx、C/chat-tool.tsx、C/assistant.tsx                                                       | 组合摘要、分派工具，通过现有 components 对象注入 |
| apps/web/ARCHITECTURE.md                                                                                   | 记录共享展示类型、业务适配和插槽的所有权         |
| E/web-source.test.tsx、E/web-search.test.tsx、E/web-fetch.test.tsx                                         | 独立验证来源与网页组件，无需聊天运行时           |
| E/chain-of-thought.test.tsx、E/reasoning-step.test.tsx                                                     | 验证分组、折叠与纯文本展示                       |
| C/web-tool.test.ts、C/chain-of-thought-summary.test.ts、C/chat-tool.test.tsx、C/assistant.process.test.tsx | 验证解析、统计、分派与真实消息链路               |

---

### Task 1：定义来源展示契约，核实消息并派生摘要

**文件：** 新增 E/web-source.aui.tsx、E/web-source.test.tsx、C/web-tool.ts、C/chain-of-thought-summary.ts 和两个同名 .test.ts 文件。

**接口：**

- E/web-source.aui.tsx 导出 `WebSource = { url: string; host: string; title: string; icon?: string }`、`WebSourceLink({ source }: { source: WebSource }): ReactElement` 和 `SourceIcons({ sources }: { sources: readonly WebSource[] }): ReactElement`。两个组件只使用传入的展示字段。
- C/web-tool.ts 从 E/web-source.aui.tsx 以 import type 引入 WebSource，导出 `toolKind(name: string): 'search' | 'fetch' | 'other'`、`readQuery(args: unknown): string | undefined`、`readHost(args: unknown): string | undefined`、`parseResults(result: unknown): WebSource[] | null` 和 `parsePage(args: unknown, result: unknown): WebSource | null`。null 表示无法解析，空数组表示有效的零条结果。
- C/web-tool.ts 导出 `ToolState = 'running' | 'action' | 'success' | 'failed' | 'cancelled'` 和 `toolState(input: ToolStateInput): ToolState`。定义 `ToolStateInput = { status: ToolCallMessagePartStatus; isError?: boolean; isPreliminary?: boolean }`，将实时与历史调用投影到同一输入。待审批或可恢复中断优先归为 action，临时结果为 running。
- C/chain-of-thought-summary.ts 导出 `summarizeProcess(parts: readonly ProcessPart[]): ProcessSummary`。ProcessPart 为当前组的展示投影，思考含 type、text、可选 timing.startedAt/completedAt（毫秒），工具含 type、toolCallId、toolName、args、result、state: ToolState。只投影 reasoning 与 tool-call。
- ProcessSummary 包含 hasReasoning、可选 reasoningSeconds、searchCount、fetchCount、otherToolCount、failedCount、cancelledCount、sources: WebSource[] 和可选 activeLabel。导出 `formatSummary(summary: ProcessSummary): string`，运行中优先当前动作，否则按规格顺序拼接非零项。

- [ ] **1. 核实输入（真实服务样本未验证）。** 对照 apps/agent/src/mastra/agents/personal-assistant.ts、同级上层 tools/web-search.ts 和 tools/web-fetch.ts，检查 C/../runtime/conversation-runtime-slot.tsx 与 C/../messages/renderable-messages.ts。取同一调用的脱敏实时与历史样本，核对 AI SDK 转换后的名称、参数、结果、错误、临时状态、取消原因和时间单位。将最小样本写入测试，注明实测或合成。缺真实样本时保留 Task 5 实测项，不能据合成样本宣称已验证。
- [x] **2. 写失败测试。** E/web-source.test.tsx 用静态来源验证链接隔离 opener、图标失败回退、传入顺序，窄屏可读性由 Task 5 在浏览器验证。C 的测试覆盖关键词和域名缺失、无标题回退、无效协议、审批与临时状态优先级、注册名和工具 ID 的精确映射、近似名称保持 other、空结果与缺结果、同一 ID 临时到完成、重复 URL 不同 ID、超过 3 个主机时按首次出现顺序保留前 3 个不同主机的图标、先失败后成功、取消、并行和未知工具。断言 0–2000、1000–3000、8000–10000 毫秒合计 5 秒，缺一段时间只显示「已思考」。两搜两读两次其他工具的摘要与规格逐字一致。
- [x] **3. 确认红灯。** 运行 `pnpm --filter web exec vitest run web-source.test.tsx web-tool.test.ts chain-of-thought-summary.test.ts`，确认缺少目标实现。
- [x] **4. 实现来源、解析和摘要。** 先在 E 实现来源行及图标列表，缺图时使用本地占位。再由 C 解析输入与结果，仅允许 HTTP(S) 链接和 HTTPS 图标。由 URL 提取 host，标题为空时用 host，siteIcon 映射为 icon。无效结果项跳过，非空列表全损坏按不可解析处理。按调用 ID 保留最新状态，按首次出现主机去重图标，最多 3 个。合并思考时间区间，排除工具等待。失败与取消不计成功。
- [x] **5. 验证。** 重跑步骤 3，全部通过。运行 `pnpm --filter web check:deps` 和 `pnpm --filter web typecheck`，无反向依赖和类型错误。
- [x] **6. 提交。** `feat(chat): 解析联网工具结果与回答过程摘要`

### Task 2：接入统一过程组与折叠状态

**文件：** 修改 E/thread-components-context.ts、E/assistant-message.aui.tsx、C/assistant.tsx、apps/web/ARCHITECTURE.md。新增 E/chain-of-thought.aui.tsx、C/chat-process.tsx、E/chain-of-thought.test.tsx。

**接口：** ThreadComponents 增加可选 `ProcessGroup: ComponentType<PropsWithChildren<{ group: ThreadGroupPart }>>`。E 导出 `ChainOfThoughtGroup({ group, summary, children }: PropsWithChildren<{ group: ThreadGroupPart; summary: ReactNode }>): ReactElement`。C 导出 `ChatProcessGroup` 作为 ProcessGroup，使用 Task 1 的 summarizeProcess 和 formatSummary。

- [x] **1. 写失败测试。** 参照 C/assistant.mermaid.test.tsx 的 useExternalStoreRuntime，渲染真实 AssistantMessage。断言思考与两个工具只有一个过程按钮、无「N 次工具调用」，正文分隔两组，纯正文无组。覆盖无插槽旧路径、自定义 ToolGroup、ReasoningGroup、独立 UI 和嵌套 TaskGroup。
- [x] **2. 补充状态测试。** 依次推送运行、工具完成等待、继续思考、正文、结束。断言仅在组结束后自动收起，手动选择优先，审批强制展开且结束后恢复，切换消息重置。历史首次收起，失败和取消可查看，键盘操作同步 aria-expanded。
- [x] **3. 确认红灯。** `pnpm --filter web exec vitest run chain-of-thought.test.tsx` 应因缺少过程视图失败。
- [x] **4. 修改分组。** 启用 ProcessGroup 且未覆盖 ToolGroup 时，普通工具路径仅含 group-chainOfThought，思考保留 group-reasoning。沿用 groupPartByType 对 standalone 的处理及现有任务判断。保留原分组映射供无插槽调用方使用。过程内默认思考先按组索引读取原文并输出 React 文本节点，Task 3 将其提取为独立组件并接入预览。
- [x] **5. 实现过程容器。** 以消息 ID 和组首索引区分状态。通过 group.indices、消息运行状态及后续片段判断组是否结束。折叠优先级为待审批、用户选择、自动状态。复用 collapsible-root 及 useScrollLock，处理等待提示与时间线，避免额外的加载图标。
- [x] **6. 接入聊天。** 在 C/chat-process.tsx 用 useAuiState 读取当前消息，仅将本组索引投影给 Task 1。用 Task 1 的 toolState 统一识别审批、取消、isError 和临时结果。将摘要文案和 E/web-source.aui.tsx 的 SourceIcons 组合为 summary，传入已去重的 sources。在 C/assistant.tsx 的 components 中注入稳定组件引用。更新 Web 架构的来源展示契约与插槽协作说明，不添加跨层例外。
- [x] **7. 验证。** 重跑步骤 3 及 `pnpm --filter web check:deps`、`pnpm --filter web typecheck`，测试通过且无依赖违规和类型错误。
- [x] **8. 提交。** `feat(chat): 统一展示连续思考与工具调用`

### Task 3：实现三行思考预览

**文件：** 新增 E/reasoning-step.aui.tsx、E/reasoning-step.test.tsx，修改 E/assistant-message.aui.tsx。

**接口：** `ReasoningStep({ group }: { group: ThreadGroupPart }): ReactElement`。按 group.indices 顺序拼接当前组的 reasoning 原文，不传入已渲染的 children。

- [x] **1. 写失败测试。** 模拟测量高度和 ResizeObserver，验证恰好 3 行无按钮、4 行有「展开全文 · N 字」、两段独立、追加后超限、缩放后不再超限、Unicode 计数与键盘收起。使用含加粗、链接、换行、缩进和 Mermaid 围栏的文本，断言短文和长文展开前后 textContent 与各自原文一致，无富文本元素、不调用图表渲染器。
- [x] **2. 确认红灯。** `pnpm --filter web exec vitest run reasoning-step.test.tsx` 缺少预览组件。
- [x] **3. 实现。** 仅替换过程视图中无自定义 ReasoningGroup 的分支。以同宽同字号纯文本测量实际溢出，预览限制 3 行。更新内容和尺寸时重新测量并清理监听。同一 React 文本节点使用 white-space: pre-wrap 和 overflow-wrap: anywhere，仅切换行数限制，禁止经 Reasoning、MarkdownText 或 HTML 注入渲染。收起时将焦点和可见位置留在本段。禁止内层纵向滚动条。
- [x] **4. 验证。** 运行 `pnpm --filter web exec vitest run reasoning-step.test.tsx chain-of-thought.test.tsx assistant.mermaid.test.tsx` 及 `pnpm --filter web typecheck`，全部通过。真实浏览器核对换行与滚动，不能只依赖模拟高度。
- [x] **5. 提交。** `feat(chat): 支持长思考分段预览与展开`

### Task 4：实现独立网页展示组件并接入聊天分派

**文件：** 新增 E/web-search.aui.tsx、E/web-fetch.aui.tsx、E/web-search.test.tsx、E/web-fetch.test.tsx、C/chat-tool.tsx、C/chat-tool.test.tsx。修改 C/assistant.tsx、apps/web/ARCHITECTURE.md。

**接口：**

- E/web-search.aui.tsx 导出 `WebSearchProps = { query?: string } & ({ status: 'complete'; results: readonly WebSource[] } | { status: 'running' | 'error' | 'cancelled' })` 和 `WebSearch(props: WebSearchProps): ReactElement`。
- E/web-fetch.aui.tsx 导出 `WebFetchProps = { status: 'complete'; source: WebSource } | { status: 'running' | 'error' | 'cancelled'; host?: string }` 和 `WebFetch(props: WebFetchProps): ReactElement`。两者均复用 E/web-source.aui.tsx 的 WebSource 与 WebSourceLink。
- C/chat-tool.tsx 导出 `ChatTool: ToolCallMessagePartComponent`。它通过 C/web-tool.ts 的 toolKind、toolState、readQuery、readHost、parseResults、parsePage 适配原始输入。将 ChatTool 注入 ThreadComponents.ToolFallback，兜底时直接使用 E/tool-fallback.aui.tsx 的 ToolFallback，禁止递归调用插槽。

- [x] **1. 写展示测试。** E 的测试直接 render 标准属性，无聊天 Provider、工具名或服务商数据。搜索返回 0、1、2、4 项，断言默认至多两项、「再看 2 条结果」与收回。两次搜索分别展开。验证运行时关键词或域名可缺省，成功阅读显示单条来源，失败与取消各有提示。
- [x] **2. 写适配测试。** C 的测试传入原始工具属性，覆盖名称识别、输入未齐、临时结果、空列表、抓取正文不进入 DOM、异常终态走兜底。未知工具仍能查看参数和结果。待审批或可恢复的中断保留原操作，点击只触发一次。已注册 UI 的优先级由 Task 5 在完整消息中验证。
- [x] **3. 确认红灯。** `pnpm --filter web exec vitest run web-search.test.tsx web-fetch.test.tsx chat-tool.test.tsx` 应因展示组件和适配入口缺失而失败。
- [x] **4. 实现共享展示。** WebSearch 保持传入顺序，仅维护当前列表的展开状态。WebFetch 直接渲染传入的来源。两者根据 status 展示运行、成功、失败或取消。组件内不访问 args、result、toolName 或运行时。
- [x] **5. 接入聊天。** 保持 AssistantMessage 的 part.toolUI 优先。ChatTool 对 action、未知工具和无法解析的成功结果，将完整原 props 交给 ToolFallback。其余调用把 running、success、failed、cancelled 依次映射到 running、complete、error、cancelled。成功时只传解析后的列表或单条来源，其他状态仅传状态和可用的关键词或域名。更新 Web 架构中的展示与分派职责。
- [x] **6. 验证。** 重跑步骤 3 和 Task 1、2 的组件及摘要测试，执行 `pnpm --filter web check:deps`、`pnpm --filter web typecheck`。全部通过，确认三个网页展示文件无 chat 引用，包括类型和重导出。
- [x] **7. 提交。** `feat(chat): 组合共享网页展示组件与聊天工具适配`

### Task 5：验证实时与历史消息以及五个原型场景

**文件：** 新增 C/assistant.process.test.tsx。发现回归时只修复 Task 1–4 中对应的文件。

**接口：** 使用生产的 ChatProcessGroup 和 ChatTool，通过 ThreadComponentsContext 注入真实 AssistantMessage。以 Task 1 的最小 UIMessage 样本经现有 useChatRuntime 和 renderableMessages 分别走模拟流与历史初始化。测试中使用受控 transport，不调用真实检索服务，不依赖 chat/runtime 内部模块。

- [x] **1. 建立回归用例。** 连续检索得到一组，正文穿插得到两组，部分失败保留成功数和失败数，长思考独立展开，同条消息内相同的 Markdown 标记在思考两态按字面显示、在正文正常渲染，混合调用在原位显示详情，已注册 part.toolUI 只渲染一次且不被 ChatTool 覆盖。补充重复渲染不累加、历史缺时间、取消、单纯正文、切换消息与审批。加入真实转换样本中发现的差异。
- [x] **2. 验证用例敏感性。** 运行 `pnpm --filter web exec vitest run assistant.process.test.tsx`。先用未注入过程插槽的对照确认新摘要断言能识别旧 UI，再启用正式组合。实际缺陷先保留失败断言，再修复并重跑至全绿。
- [x] **3. 浏览器验收。** 运行 `pnpm --filter web dev`，使用本地测试会话和受控数据，按规格验收表对比原型。在桌面、375 px、320 px 下切换明暗主题及字号。检查键盘、滚动定位、窄屏摘要文字与来源可读性、无横向溢出、自动收起与手动优先。刷新同一会话，核对工具名称、链接、计数和正文顺序。没有真实样本的项目明确注明未验证。
- [x] **4. 全量验证。** 依次执行 `pnpm --filter web check:deps`、`pnpm --filter web typecheck`、`pnpm --filter web lint`、`pnpm --filter web test`、`pnpm --filter web build` 和 `git diff --check`。预期退出码均为 0，无新增跨层引用、类型错误、测试失败或构建错误。
- [x] **5. 核对边界。** 检查最终差异及 Web 架构说明，确认无反向依赖、无重复计数状态、无协议和存储变更，列出实测与模拟验证的范围。
- [x] **6. 提交。** `test(chat): 覆盖回答过程与历史消息的展示一致性`
