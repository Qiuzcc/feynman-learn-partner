# 聊天上下文自动管理实现计划

> **面向代理式工作者** 按项目约定使用 superpowers:executing-plans 在当前工作区逐任务执行，以复选框跟踪。仅在用户明确要求时使用 superpowers:subagent-driven-development。

**目标** 新聊天预算默认 200K，兼容小窗口，移除双端用量管理入口及请求，复述评估解除预算依赖，保留供应商超限处理。保持思考强度和历史会话行为。

**架构** Agent runtime 根据模型记录确定预算，路由保存绑定。复述评估只消费默认生成器提供的模型和供应商参数。Web 沿用现有 RPC 类型和可选插槽，停止传入用户预算和挂载用量组件。保留服务、存储和独立组件。

**技术栈** TypeScript、Hono、Zod、Drizzle、Mastra、React、Vitest、Node Test、PostgreSQL。

**规格** [聊天上下文自动管理设计](../specs/2027-01-01-chat-context-budget-design.md)

## 执行准备与文件分工

从仓库根目录执行。下文 A 代表 `apps/agent/src/`，I 代表 `apps/agent/tests/integration/api/`，W 代表 `apps/web/src/`。各任务列出的文件均已有，测试文件与被测 Web 组件同目录。除测试用例外无需新增模块。

| 文件（相对以上目录） | 职责 |
| --- | --- |
| A `services/settings/settings-types.ts`、`services/settings/public-services.ts`、`runtime/runtime.ts` | 复用 DEFAULT_CONTEXT_LIMIT、计算预算、区分聊天与其他任务 |
| A `schemas/conversations.ts`、`api/routes/conversations.ts` | 区分请求字段缺省和显式空值，创建、更新及分支 |
| A `services/settings/settings.ts`、`mastra/memory/memory.ts`、`api/routes/chat.ts` | 核对省略写入、阈值和执行权，已有行为满足时无需修改 |
| A `runtime/runtime.ts`、`services/retelling/{reports,assessment}.ts` | 解耦评估模型选择和聊天预算，保留供应商错误映射与报告校验 |
| W `features/settings/conversation-settings.tsx`、`features/settings/models/{model-options.ts,use-model-options.ts,add-model-dialog.tsx,model-settings.tsx}` | 设置草稿、模型能力和保存载荷 |
| W `features/chat/components/model-selector.tsx`、`features/chat/runtime/conversation-runtime-slot.tsx`、`features/chat/conversations/{use-draft-conversation.ts,api.ts}` | 草稿与已存配置转换、请求序列化 |
| W `features/chat/components/assistant.tsx`、`features/retelling/assessment-errors.ts` | 解除用量组件挂载、调整内容过长反馈 |

先运行 `pnpm db:test:up`，确认 Docker 测试库在 5433 端口就绪，使用现有 tests/helpers/postgres.ts，避免连接开发数据库。集成测试串行运行。每个任务先运行所列测试确认新断言因旧行为失败，再实现并复跑至通过。已满足的保护性断言保持绿色。执行完整计划时每个任务单独提交，仅暂存该任务文件。

### Task 1：建立聊天预算规则并接入新会话

- [x] 在 A `services/settings/settings-types.test.ts` 增加 `it('caps chat history at the smaller known window')`。使用设计表中全部样本，含 null，断言 `expect(chatContextLimit(window)).toBe(expected)`。
- [x] 在 I `conversations.integration.ts` 覆盖默认模型已保存 1M 偏好、草稿显式旧档位 400K、窗口 32K、未知窗口。通过 POST 后重新 GET，断言 `assert.equal(conversation.modelConfig.contextUsageLimit, expected)`，并检查模型与思考档位。检查无绑定旧会话的聊天回退。I `guest-runtime.integration.ts` 保留游客公共模型只读及小窗口断言。
- [x] 运行 `pnpm --filter agent test src/services/settings/settings-types.test.ts` 和 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/{conversations,guest-runtime}.integration.ts`。确认当前旧偏好泄漏或小窗口得到 null。
- [x] 在 settings-types.ts 提供 `chatContextLimit(contextWindow: number | null): number`，返回 `Math.min(contextWindow ?? DEFAULT_CONTEXT_LIMIT, DEFAULT_CONTEXT_LIMIT)`。公共模型的两处同类计算复用它。保持档位校验函数独立。
- [x] 在 runtime.ts 给 `BindingInput` 增加内部可选标志 `autoChatBudget?: boolean`，只由服务端传入。内部签名改为 `bindDefaultModel(owner: Owner, autoChatBudget = false)`。bindModel 找不到历史绑定且没有显式模型时，回退调用 bindDefaultModel(owner, true)。本任务先保持复述路径，任务 3 单独处理。显式工作流阶段维持旧语义。会员自动路径先用不带预算的输入完成 bindingFromEntry 的模型及推理校验，再用行内原生窗口设置返回绑定的预算，避免 32K 进入档位校验。已有绑定优先直接返回。
- [x] 在 createConversation 对会员默认和指定模型均启用自动策略，持久化完整绑定。游客仍走原校验。禁止从 HTTP 展开内部标志。保持 fork 复制源绑定。检查 I `runtime.integration.ts` 和 `workflow.integration.ts` 中非聊天用例。
- [x] 复跑本任务命令并运行 `pnpm --filter agent typecheck`，预期通过。提交 `feat(agent): 按模型原生窗口确定新会话预算`。

### Task 2：兼容既有绑定与无预算字段的请求

- [x] 在 I `conversations.integration.ts` 增加省略预算的 POST 和 PUT，分别断言 201 和 200。预置历史 400K、1M、null、32K 绑定，同模型只调思考强度后断言 `assert.equal(updated.modelConfig.contextUsageLimit, previous)`，同时校验新的思考强度。换到 128K 模型后应为 128000。分支继承原绑定。非法档位、跨用户访问仍被拒绝。
- [x] 在 I `chat.integration.ts` 验证首次聊天执行后 `assert.equal((await usage(id)).messageThreshold, 160_000)`，切换至 128K 后下次执行为 102400。保留 setBudget 对显式 400K 和 null 的 320000、128000 断言，以及 GET 不触发写入的测试。用 I `settings.integration.ts` 验证保存默认模型时省略旧偏好不会清空它。
- [x] 运行 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/{conversations,chat,settings}.integration.ts`，确认缺字段请求目前返回 400。
- [x] 将 modelConfigSchema 的预算改为 `z.literal(CONTEXT_LIMIT_TIERS).nullable().optional()`。保留严格请求对象和可含任意数值的响应结构。新建始终按任务 1 处理。更新时仅当会员省略预算才启用自动策略，显式值及游客继续走原校验。
- [x] 在 updateModel 的 withExecution 内从 ownedThread 读取最新 runtimeConfig。会员同模型且省略预算时，用原绑定的预算覆盖候选值，直接赋值以保留 null。不要使用 conversation-dto.ts 补齐后的顶层 contextUsageLimit 判断空值。无绑定或换模型采用新计算值。保持原子更新、所有权检查和其他 metadata。确认设置服务省略字段时不更新该列。
- [x] 复跑集成测试和 `pnpm --filter agent test src/mastra/memory/memory.test.ts`，再运行 `pnpm --filter agent rpc:types`。确认类型生成成功，W `lib/http/rpc-types.ts` 推导的 ConversationModelConfigInput 允许省略，响应字段仍必需。提交 `feat(agent): 支持自动预算并保留历史会话绑定`。

### Task 3：解除复述评估的预算依赖，保留供应商超限反馈

- [x] 在 I `retelling-reports.integration.ts` 扩展现有本地供应商夹具，逐例重置响应与调用记录。预置 1M 原生窗口、200K 偏好，返回有效报告并附 `usage: { prompt_tokens: 209000, completion_tokens: 1000, total_tokens: 210000 }`。断言 `assert.equal(response.status, 200)`，重新读取会话确认本轮报告已保存。另测 128K 窗口配历史 1M 偏好，断言 `assert.equal(inputs.length, 1)` 且提交成功，排除模型解析阶段误报 409。
- [x] 同一集成套件覆盖供应商拒绝后接口返回 413、前一轮报告和转写不变、恢复正常响应后可再次提交。A `services/retelling/assessment.test.ts` 保留已有长度错误识别用例，补充供应商直接返回 413、仅有高 inputTokens 的有效结果及无用量结果。保留截断和无效输出返回 502 的测试。
- [x] 运行 `pnpm --filter agent test src/services/retelling/assessment.test.ts` 与 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/{retelling-reports,retelling-finish,guest-reports}.integration.ts`。旧实现应在 210K 有效报告处返回 413，在偏好与窗口冲突时返回 409。供应商超限用例应持续通过。
- [x] 调整 A `runtime/runtime.ts` 的 `bindDefaultModel(owner: Owner, autoChatBudget = false): Promise<Binding>`，同步更新 bindModel、bindWorkflowModels、resolveDefaultGeneration 的调用。会员默认模型查询只选模型 ID 和思考强度，回退设置只取这两项。移除旧预算偏好的读取和校验，聊天分支使用任务 1 的公式，评估分支的会员绑定预算为 null。游客保持 ensurePublicBinding 和 modelFetch 限制。resolveDefaultGeneration 直接返回 `generationFor(owner, binding, true)`，保留结构化输出校验及原推理参数。
- [x] 在 A `services/retelling/reports.ts` 取消解构和传递 contextLimit。在 A `services/retelling/assessment.ts` 删除 AssessmentInput 的该字段、对应解构和生成后的 usage 比较。保留 APICallError 的 413、长度错误匹配、publicError 优先级、finishReason 与报告结构检查。沿用 tooLong() 的 413，提示使用设计中的内容过长文案。保留失败清理、计量和保存事务。
- [x] 清理 I `retelling-finish.integration.ts` 中的 contextLimit 模拟值。核查 A `api/server.ts` 和 `api/routes/retellings.ts` 注入的默认生成器类型。复跑本任务全部测试和 `pnpm --filter agent typecheck`，确认有效报告落库、真实超限可重试、游客配额仍有效。提交 `fix(agent): 解除复述评估对聊天上下文预算的依赖`。

### Task 4：精简模型选择与设置表单

- [x] 更新 W `features/settings/conversation-settings.test.tsx`、`models/{model-options.test.ts,use-model-options.test.tsx,add-model-dialog.test.tsx,model-settings.test.tsx}` 和 W `features/chat/components/model-selector.test.tsx`。覆盖旧偏好加载后表单干净、选择模型和思考强度仍可保存、保存失败恢复。对真实回调使用 `expect(payload).not.toHaveProperty('contextUsageLimit')`。编辑模型只改名称或凭据时断言 `expect(payload).not.toHaveProperty('contextWindow')`，预设添加仍提交已知窗口。
- [x] 在 W `features/chat/conversations/api.test.ts`、`features/chat/runtime/conversation-runtime-slot.test.tsx` 验证草稿建会话和已有会话更新的序列化 JSON 均无预算键。检查换模型、只调推理、连续操作与响应失败后选中值，不用模拟的显示对象代替请求证据。
- [x] 运行 `pnpm --filter web test src/features/settings src/features/chat/components/model-selector.test.tsx src/features/chat/conversations/api.test.ts src/features/chat/runtime/conversation-runtime-slot.test.tsx`，确认旧实现仍传隐藏值。
- [x] 清理会话设置与模型选择器的容量展示、分组、提示、校验、脏值比较和预算写入。model-options.ts 保留推理档位归一化规则，删除仅用于选择窗口的计算与导入。区分只读响应和请求类型，草稿转显示对象时可用 null 表示未绑定。取消 use-model-options.ts 的游客硬编码展示值。保存仅构造 modelEntryId 与原有可选 reasoningLevel，不透传 DTO。
- [x] 删除添加及编辑表单的窗口输入、相关状态和校验，移除列表及预设的容量文案。保留预设数据映射和连接测试。更新仅省略窗口字段，避免提交 null。核对设置版本冲突、连接失败和未保存提醒。
- [x] 复跑以上 Web 测试及 `pnpm typecheck:web`，预期通过。提交 `feat(web): 隐藏上下文配置并保留模型与思考强度选择`。

### Task 5：停止挂载用量面板，完成双端验收

- [x] 更新 W `features/chat/components/{assistant.test.tsx,assistant.slash.test.tsx}` 和 `features/chat/runtime/{conversation-runtime-slot.test.tsx,chat-runtime-integration.test.tsx}` 的产品挂载断言。移除 chat-runtime-integration.test.tsx 中直接返回 null 的 ContextUsageIndicator 模拟，以免掩盖误挂载。使用有历史消息、缺少估算数据的会话，覆盖打开、生成结束、切换和重试。断言 `expect(screen.queryByRole('button', { name: /上下文用量/ })).toBeNull()`、`expect(apiMocks.getContextUsage).not.toHaveBeenCalled()` 及 compactContext 零调用。保留独立 context-usage.test.tsx 和 thread-overlays.test.tsx 的组件能力验证。
- [x] 更新 W `features/retelling/assessment-flow.test.tsx` 的 413 用例，确认能返回修改且保留内容。运行 `pnpm --filter web test src/features/chat src/features/retelling/assessment-flow.test.tsx`，确认旧挂载和请求被捕获。
- [x] 在 assistant.tsx 移除 ContextUsageSlot 和 ComposerContextUsage 注入及其独占依赖。在 conversation-runtime-slot.tsx 停止计算和传递展示专用 contextUsageLimit，保留 modelConfig 数据及用户选择。通用 composer 保持可选插槽。保留 conversations/api.ts 和 compact-thread-context.ts 的能力。按规格更新 assessment-errors.ts 的过长反馈。
- [x] 复跑上一步测试。运行 `pnpm test`、`pnpm --filter agent test:backend`、`pnpm typecheck`、`pnpm --filter web lint` 和 `git diff --check`，均应退出 0。确认手动压缩服务仍能授权调用，拒绝越权，自动整理失败能释放执行权。检查依赖方向、请求类型和数据库差异。
- [x] 用 `pnpm dev` 验收 Web，停止该开发进程并用 `pnpm dev:backend` 单独启动后端，使用 `pnpm dev:desktop` 验收桌面。分别记录游客和会员在窄屏及宽屏的设置、模型菜单、输入框、Tab 焦点和斜杠菜单。检查无空位、无用量入口，知识文档与思考强度仍能使用。网络面板保留日志，完成建会话、追问、刷新、切换、重试和分支，确认 /context/usage 与 /context/compact 均为零请求。
- [x] 用隔离测试数据验证已保存 32K 绑定可在上一版本服务端继续对话。记录实际绑定、阈值、客户端版本和通过情况。若旧版读取失败，阻止回退并先修复兼容路径。按规格中的顺序发布，本任务不执行部署。
- [x] 确认聊天用量服务仍可调用，复述评估成功和超限路径均符合任务 3，思考强度策略保持不变。提交 `feat(web): 停止展示和查询聊天上下文用量`。

## 执行与验收记录

2027-01-01，五项任务完成。复选框按交付结果记录，实际验证方式有以下调整。

- 新旧偏好、默认模型和指定模型复用 runtime.integration.ts 已有夹具。设置回写只调整请求体，保留旧预算列。32K 与未知窗口由预算函数表格测试覆盖。32K 另外通过隔离测试库在新版创建会话，再用基线 3b98450 的服务端读取和续聊，确认绑定为 32,000、执行后整理阈值为 25,600。
- 复述集成测试用本地供应商报告 210K 用量，验证有效报告入库。供应商拒绝超长请求时仍返回 413，历史偏好超出当前模型窗口时已不再误报 409。保留默认生成器原有的 LanguageModel 类型收窄。
- 为保留正在运行的开发服务，使用独立端口、真实测试后端和本地模拟模型。Chrome 与 Electron 测试窗口分别运行 Web 与桌面渲染器，覆盖会员与游客、宽窄窗口、连续问答、刷新、斜杠菜单、Tab 导航和分支失败后重试。分支的观察模型调用采用与集成测试相同的模拟方式。会员验证修改思考强度的请求无预算字段。四组均未发起用量查询和手动整理请求。未测试打包安装或外部模型服务。
- 双端检查发现分支重建失败时会暴露内部术语。会话层根据 OM_REBUILD_FAILED 显示“暂时无法处理会话记录，请稍后重试。”，原错误码保留。
- pnpm test 通过 1,597 项，后端 API 集成测试通过 108 项。全仓类型检查、Web lint 和差异空白检查通过。未执行部署。
