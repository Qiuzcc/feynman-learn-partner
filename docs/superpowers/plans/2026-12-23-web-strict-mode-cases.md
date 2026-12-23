# Web StrictMode 回归清单

对应[实施计划](./2026-12-23-web-strict-mode.md)。基准提交 `fe21e0d`，原默认组 1049 项通过。严格组 63 项失败，另有 1 项停滞。表中“停滞”来自两次未完成的全量运行，该项在后续限定范围的对照中排除，不能计为通过。

以下是基线的完整用例名，文件相对于 `apps/web/src/`。按任务核对并填写最后一列，格式为“行为缺陷 / 测试假设 / 兼有”三选一，加上修复证据与普通、严格两组结果。可引用同一任务的公共证据。改名或拆分时保留原行并标出新用例。实施时如有新增失败，在表后追加，不覆盖原始数据。

| 编号 | Task | 基线 | 文件 | 用例全名 | 归因与复测 |
| --- | ---: | --- | --- | --- | --- |
| 01 | 2 | 失败 | `features/chat/runtime/chat-runtime-integration.test.tsx` | persistent runtime view integration does not queue a chat draft and only sends once after cancellation | 行为缺陷，解绑不再删除记录，双组通过 |
| 02 | 2 | 失败 | `features/chat/runtime/chat-runtime-integration.test.tsx` | persistent runtime view integration uses the latest user message as the replacement only for an edit (enter) | 行为缺陷，解绑不再删除记录，双组通过 |
| 03 | 2 | 失败 | `features/chat/runtime/chat-runtime-integration.test.tsx` | persistent runtime view integration uses the latest user message as the replacement only for an edit (button) | 行为缺陷，解绑不再删除记录，双组通过 |
| 04 | 2 | 失败 | `features/chat/runtime/chat-runtime-integration.test.tsx` | persistent runtime view integration uses the latest user message as the replacement only for an edit (cancel) | 行为缺陷，解绑不再删除记录，双组通过 |
| 05 | 2 | 失败 | `features/chat/runtime/chat-runtime-integration.test.tsx` | persistent runtime view integration renders a new user message creation time in the hover action bar | 行为缺陷，解绑不再删除记录，双组通过 |
| 06 | 2 | 失败 | `features/chat/runtime/chat-runtime-integration.test.tsx` | persistent runtime view integration sends a welcome suggestion directly in a signed-in conversation | 行为缺陷，解绑不再删除记录，双组通过 |
| 07 | 2 | 失败 | `features/chat/runtime/chat-runtime-integration.test.tsx` | persistent runtime view integration keeps suggestions mounted but hidden while the composer has text | 行为缺陷，解绑不再删除记录，双组通过 |
| 08 | 2 | 失败 | `features/chat/runtime/chat-runtime-integration.test.tsx` | persistent runtime view integration hides suggestions until the last attachment is removed from a blank draft | 行为缺陷，解绑不再删除记录，双组通过 |
| 09 | 2 | 失败 | `features/chat/runtime/chat-runtime-integration.test.tsx` | persistent runtime view integration waits for committed input before hiding welcome suggestions | 行为缺陷，解绑不再删除记录，双组通过 |
| 10 | 2 | 失败 | `features/chat/runtime/chat-runtime-integration.test.tsx` | persistent runtime view integration keeps rendered messages when the real chat view unmounts and remounts | 行为缺陷，解绑不再删除记录，双组通过 |
| 11 | 2 | 失败 | `features/chat/runtime/chat-runtime-integration.test.tsx` | 游客编辑遇到 quota 时保留原回复或读取已接受的消息 | 行为缺陷，解绑不再删除记录，双组通过 |
| 12 | 2 | 失败 | `features/chat/runtime/chat-runtime-integration.test.tsx` | 游客编辑遇到 search 时保留原回复或读取已接受的消息 | 行为缺陷，解绑不再删除记录，双组通过 |
| 13 | 2 | 失败 | `features/chat/runtime/chat-runtime-integration.test.tsx` | 游客编辑遇到 duplicate 时保留原回复或读取已接受的消息 | 行为缺陷，解绑不再删除记录，双组通过 |
| 14 | 2 | 失败 | `features/chat/runtime/chat-runtime-integration.test.tsx` | 游客编辑遇到 disconnect 时保留原回复或读取已接受的消息 | 行为缺陷，解绑不再删除记录，双组通过 |
| 15 | 2 | 失败 | `features/chat/runtime/conversation-runtime-slot.test.tsx` | ConversationRuntimeSlot unsubscribes and detaches on unmount | 兼有，按绑定验证订阅与释放，双组通过 |
| 16 | 3 | 停滞 | `components/markdown/markdown-editor.integration.test.tsx` | projects imported markup only while reading without changing the original Crepe document | 行为缺陷，独立宿主与延后创建，双组通过 |
| 17 | 3 | 失败 | `components/markdown/markdown-editor.test.tsx` | MarkdownEditor syncs read-only changes without rebuilding Crepe | 行为缺陷，独立宿主与延后创建，双组通过 |
| 18 | 4 | 失败 | `features/chat/conversations/conversations-provider.test.tsx` | ConversationsProvider loads welcome suggestions once when the app starts | 行为缺陷，派发前检查取消，双组通过 |
| 19 | 4 | 失败 | `features/chat/conversations/conversations-provider.test.tsx` | ConversationsProvider reuses startup suggestions when drafts are recreated | 行为缺陷，派发前检查取消，双组通过 |
| 20 | 5 | 失败 | `app/app-shell.test.tsx` | AppShell routing renders the document editor at a direct knowledge document url | 兼有，校验实际 visit 次数与加载 Promise 复用，双组通过 |
| 21 | 5 | 失败 | `features/knowledge-base/document-page.test.tsx` | KnowledgeDocumentRoute exports only the saved version without revisiting the document | 行为缺陷，取消旧访问并隔离结果，双组通过 |
| 22 | 5 | 失败 | `features/knowledge-base/document-page.test.tsx` | KnowledgeDocumentRoute keeps the new document open when the unmounted page receives a late save 404 | 行为缺陷，取消旧访问并隔离结果，双组通过 |
| 23 | 5 | 失败 | `features/knowledge-base/document-page.test.tsx` | KnowledgeDocumentRoute ignores a late visit response after the route id changes | 行为缺陷，取消旧访问并隔离结果，双组通过 |
| 24 | 5 | 失败 | `features/knowledge-doc/workspace-run.test.tsx` | replaces an inaccessible deep link without revealing the previously visited document | 行为缺陷，取消旧访问并隔离结果，双组通过 |
| 25 | 6 | 失败 | `features/knowledge-base/knowledge-page.test.tsx` | KnowledgeRoute 提交失败保留列表并允许重试 | 兼有，派发前核验版本并取消旧读取，双组通过 |
| 26 | 6 | 失败 | `features/knowledge-base/knowledge-page.test.tsx` | KnowledgeRoute 首次加载期间不猜测总数，空库返回后显示零 | 兼有，派发前核验版本并取消旧读取，双组通过 |
| 27 | 6 | 失败 | `features/knowledge-base/knowledge-page.test.tsx` | KnowledgeRoute 切到空收藏仍显示全库篇数且不补发请求 | 兼有，派发前核验版本并取消旧读取，双组通过 |
| 28 | 6 | 失败 | `features/knowledge-base/knowledge-page.test.tsx` | KnowledgeRoute 收藏中导入后等待全库请求恢复总数 | 兼有，派发前核验版本并取消旧读取，双组通过 |
| 29 | 6 | 失败 | `features/knowledge-base/knowledge-page.test.tsx` | KnowledgeRoute 收藏中删除后等待全库请求恢复总数 | 兼有，派发前核验版本并取消旧读取，双组通过 |
| 30 | 6 | 失败 | `features/knowledge-base/knowledge-page.test.tsx` | KnowledgeRoute 切换身份后直到新请求成功都不显示旧篇数 | 兼有，派发前核验版本并取消旧读取，双组通过 |
| 31 | 6 | 失败 | `features/knowledge-base/knowledge-page.test.tsx` | KnowledgeRoute 列表失败时不显示空态，切换分类后清除过期错误 | 兼有，派发前核验版本并取消旧读取，双组通过 |
| 32 | 6 | 失败 | `features/knowledge-base/knowledge-page.test.tsx` | KnowledgeRoute reloads after favoriting so an older in-flight list cannot restore stale data | 兼有，派发前核验版本并取消旧读取，双组通过 |
| 33 | 6 | 失败 | `features/knowledge-base/knowledge-page.test.tsx` | KnowledgeRoute reloads after deleting so an older in-flight list cannot restore the deleted row | 兼有，派发前核验版本并取消旧读取，双组通过 |
| 34 | 6 | 失败 | `features/knowledge-base/knowledge-page.test.tsx` | KnowledgeRoute 删除与旧列表同批完成，后续刷新失败时也不恢复已删除行或过期篇数 | 兼有，派发前核验版本并取消旧读取，双组通过 |
| 35 | 6 | 失败 | `features/knowledge-base/knowledge-page.test.tsx` | KnowledgeRoute disables same-row actions until a delayed favorite response completes | 兼有，派发前核验版本并取消旧读取，双组通过 |
| 36 | 6 | 失败 | `features/knowledge-base/knowledge-page.test.tsx` | KnowledgeRoute disables same-row actions until a delayed delete response completes | 兼有，派发前核验版本并取消旧读取，双组通过 |
| 37 | 6 | 失败 | `features/knowledge-base/knowledge-page.test.tsx` | KnowledgeRoute ignores a favorite result after switching tabs | 兼有，派发前核验版本并取消旧读取，双组通过 |
| 38 | 6 | 失败 | `features/knowledge-base/knowledge-page.test.tsx` | KnowledgeRoute ignores a late response for an older search | 兼有，派发前核验版本并取消旧读取，双组通过 |
| 39 | 7 | 失败 | `features/knowledge-base/confirm-dialog.test.tsx` | ConfirmDialog makes background inert and restores focus to the trigger on close | 行为缺陷，按本轮打开恢复触发器，双组通过 |
| 40 | 8 | 失败 | `app/app-shell.test.tsx` | AppShell knowledge doc panel mounts the panel when the command opens it | 测试假设，计算存活面板，双组通过 |
| 41 | 8 | 失败 | `features/knowledge-doc/knowledge-doc-context.test.tsx` | rechecks the review stage when another window saved a draft before our first poll | 测试假设，按业务阶段分配读取响应并核对实际写入，双组通过 |
| 42 | 8 | 失败 | `features/knowledge-doc/use-knowledge-doc-run.test.ts` | useKnowledgeDocRun exposes all runs newest first and reloads the list | 测试假设，显式重读增量为一，双组通过 |
| 43 | 8 | 失败 | `features/knowledge-doc/workspace-run.test.tsx` | ignores a late empty refresh after exit instead of starting or opening a run | 测试假设，按业务阶段分配读取响应并核对实际写入，双组通过 |
| 44 | 9 | 失败 | `features/settings/models/add-model-dialog.test.tsx` | AddModelDialog retries loading provider presets after a failure | 测试假设，按用户动作分离初始 GET、重试及单次写入，双组 150 项通过 |
| 45 | 9 | 失败 | `features/settings/models/model-settings.test.tsx` | ModelSettings shows a retryable error when loading fails | 测试假设，按用户动作分离初始 GET、重试及单次写入，双组 150 项通过 |
| 46 | 9 | 失败 | `features/settings/models/model-settings.test.tsx` | ModelSettings closes the add dialog and refreshes the list after saving | 测试假设，按用户动作分离初始 GET、重试及单次写入，双组 150 项通过 |
| 47 | 9 | 失败 | `features/settings/models/model-settings.test.tsx` | ModelSettings keeps the dialog and entered key visible when saving fails | 测试假设，按用户动作分离初始 GET、重试及单次写入，双组 150 项通过 |
| 48 | 9 | 失败 | `features/settings/speech-settings.test.tsx` | 只有已接入的服务可选，追加语音只发送该服务密钥 | 测试假设，按用户动作分离初始 GET、重试及单次写入，双组 150 项通过 |
| 49 | 9 | 失败 | `features/settings/speech-settings.test.tsx` | 换密钥时不回填，阻止套餐，取消会丢弃输入 | 测试假设，按用户动作分离初始 GET、重试及单次写入，双组 150 项通过 |
| 50 | 9 | 失败 | `features/settings/speech-settings.test.tsx` | 重新测试不发送凭据 | 测试假设，按用户动作分离初始 GET、重试及单次写入，双组 150 项通过 |
| 51 | 9 | 失败 | `features/settings/use-ai-services.test.tsx` | 草稿隔离，版本冲突 后重读，退出清除输入 | 测试假设，按用户动作分离初始 GET、重试及单次写入，双组 150 项通过 |
| 52 | 9 | 失败 | `features/settings/use-ai-services.test.tsx` | 草稿隔离，提交后断网 后重读，退出清除输入 | 测试假设，按用户动作分离初始 GET、重试及单次写入，双组 150 项通过 |
| 53 | 9 | 失败 | `features/settings/versioned-settings.test.tsx` | sends the source version even at zero and omits an unchanged connection key | 测试假设，按用户动作分离初始 GET、重试及单次写入，双组 150 项通过 |
| 54 | 9 | 失败 | `features/settings/versioned-settings.test.tsx` | reloads only on explicit conflict recovery, without replaying the edit | 测试假设，按用户动作分离初始 GET、重试及单次写入，双组 150 项通过 |
| 55 | 9 | 失败 | `features/settings/versioned-settings.test.tsx` | routes identity changes to session verification, not settings reload | 测试假设，按用户动作分离初始 GET、重试及单次写入，双组 150 项通过 |
| 56 | 9 | 失败 | `features/settings/web-search-settings.test.tsx` | 搜索单选只预览，取消不请求，切换失败保留原供应商 | 测试假设，按用户动作分离初始 GET、重试及单次写入，双组 150 项通过 |
| 57 | 10 | 失败 | `components/assistant-ui/elements/use-context-usage.test.tsx` | useContextUsage ignores a late estimate after a newer reply arrives | 测试假设，改测待决活动数及旧值隔离，双组 22 项通过 |
| 58 | 10 | 失败 | `components/assistant-ui/elements/use-context-usage.test.tsx` | useContextUsage estimates usage for missing metadata | 测试假设，改测待决活动数及旧值隔离，双组 22 项通过 |
| 59 | 10 | 失败 | `components/assistant-ui/elements/use-context-usage.test.tsx` | useContextUsage estimates usage for missing steps | 测试假设，改测待决活动数及旧值隔离，双组 22 项通过 |
| 60 | 10 | 失败 | `components/assistant-ui/elements/use-context-usage.test.tsx` | useContextUsage estimates usage for invalid usage | 测试假设，改测待决活动数及旧值隔离，双组 22 项通过 |
| 61 | 10 | 失败 | `components/assistant-ui/elements/use-context-usage.test.tsx` | useContextUsage estimates usage for negative usage | 测试假设，改测待决活动数及旧值隔离，双组 22 项通过 |
| 62 | 10 | 失败 | `components/assistant-ui/elements/use-context-usage.test.tsx` | useContextUsage estimates usage for custom context usage | 测试假设，改测待决活动数及旧值隔离，双组 22 项通过 |
| 63 | 11 | 失败 | `app/desktop-offline.test.tsx` | keeps the desktop workspace blocked through retries until the session resolves | 测试假设，一次性错误被清理请求消耗，阶段化断线与旧复核隔离，双组通过 |
| 64 | 11 | 失败 | `features/retelling/overview-page.test.tsx` | 加载失败后可重试读取当前工作区 | 测试假设，一次性 503 及事后信号取样，改测取消事件、显式重试增量，双组通过 |

## 执行时新增的基线差异

- Task 3 · 严格组额外出现 `markdown-editor.integration.test.tsx` 的 `closes fullscreen on masking and keeps wheel scrolling outside the diagram zoom handler` 失败。
- Task 11 · 普通组在第 64 项出现间歇性失败，首次全量 1048/1049。单文件两次运行结果不同。

- Task 12 · 欢迎请求延后后，普通组的 workspace-recovery 首个请求变为列表。改为仅挂起建议路径，两组各 12 项通过。全量对照均通过 1068 项，原 1049 项无缺失。

## 默认开启后复测

首次开启公共配置后执行 `pnpm --filter web test`，133 个文件、1068 项全部通过。原有 1049 项完整保留，新增 19 项。基线 64 项中 23 项归为行为缺陷，25 项归为测试假设，16 项两者兼有。两处既有局部 StrictMode 包裹已删除，由公共配置覆盖。

独立审查后补充确认框遮罩恢复 1 项、同 ID 换户迟到响应 2 项及 AI 服务身份变化 1 项，默认全量 1072 项通过。[补充验收记录](./2026-12-23-web-strict-mode.md#独立审查后的修复与复测)列出了额外请求和导入标记的验证结果。
