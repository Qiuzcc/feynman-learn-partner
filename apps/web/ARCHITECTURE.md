# Web 架构

Web 在浏览器和桌面容器中共用 React 应用。桌面主进程在页面就绪和原生全屏切换时通知 preload 更新根元素的 `data-desktop-fullscreen` 属性。[窗口留白 Hook](src/components/workspace/use-desktop-traffic-light-inset.ts) 据此为非全屏窗口的系统按钮留位，包括最大化窗口。下文源码路径相对于 `apps/web/src/`。先看要改变的行为由谁决定，再沿实际调用路径查找入口。[开发约定](AGENTS.md)列出验证命令。

## 入口与职责

[main.tsx](src/main.tsx) 在共用根的 React StrictMode 内挂载 [App](src/app/app.tsx)。Web 和桌面开发环境会额外检查渲染、Effect 和 ref 的清理，生产构建不执行开发重放。全局 Provider 提供主题、字号和会话，TanStack Router 使用 hash 历史。[根路由](src/routes/__root.tsx) 进入 [WorkspaceGate](src/app/workspace/workspace-gate.tsx)，根据身份、连接状态和导航意图决定显示准备状态、登录或恢复入口、离线页还是已验证的工作区。

| 位置                       | 负责的决策                                                          | 边界                                                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `app/`、`routes/`          | 应用组装、路由参数、身份切换和跨功能协调                            | 路由树由工具生成。具体业务操作保留在功能内                                                                                                                   |
| `features/auth/`           | 会话验证、匿名建号、登录和退出                                      | 通过认证上下文打开登录表单和注册录音收尾操作，不操作聊天运行时                                                                                               |
| `features/chat/`           | 会话、消息、聊天运行时和聊天页面                                    | 业务组件将模型、文档操作和会话状态接入共享 UI                                                                                                                |
| `features/settings/`       | 账户、模型、外观、对话、搜索和语音识别设置                          | 模型选项及其刷新归设置功能管理，聊天负责当前会话的选择                                                                                                       |
| `features/knowledge-base/` | Markdown 批量导入与单篇导出、文档检索、收藏、重命名、编辑和删除     | 知识库页面按选择顺序逐篇校验并提交文件名和 UTF-8 正文，离开页面或释放工作区时停止导入，详情页直接导出当前已保存的正文                                        |
| `features/retelling/`      | 学习概览、复述准备、独立录音页、草稿与历史报告                      | 路由注入会话导航，采集模块仅通过回调交付内存中的音频帧                                                                                                       |
| `features/knowledge-doc/`  | 会话关联的知识文档生成、步骤、预览及草稿                            | 由聊天集成层提供会话标识和打开面板的回调                                                                                                                     |
| `components/`              | 跨功能界面，包括工作区布局、对话 UI、Markdown、主题、外观和基础控件 | 不导入功能实现或应用入口                                                                                                                                     |
| `lib/`                     | HTTP、存储、服务地址、工作区类型及 Web 端共用定义                   | 不持有功能页面状态。HTTP 类型由 lib/http 经仅类型入口 `@agent-rpc` 读取，跨端运行时值与复述 WebSocket 消息协议由 [contracts](../../packages/contracts/) 维护 |
| `test/`、就近的测试文件    | 测试环境、夹具与行为验证                                            | 生产源码不能引用测试辅助实现                                                                                                                                 |

例如，改动侧栏、分隔条和草稿工具栏的展示时看 `components/workspace/`。决定哪个用户的工作区应挂载时看 `app/workspace/`。修改聊天中的模型选择行为时看 `features/chat/components/`，模型选项来源则在 `features/settings/models/`。

## 首屏与异步加载

- [WorkspaceGate](src/app/workspace/workspace-gate.tsx) 根据现有身份与导航决定是否挂载异步 WorkspaceProviders。公开入口可在验证期间并行加载工作区和目标聊天页代码，验证前不读取私人数据。复核遮罩不销毁已挂载工作区。聊天与后台任务的生命周期仍归工作区。
- [页面加载器](src/app/page-loaders.ts) 将页面代码与静态路由定义分开。路由保留地址、参数和重定向。私有对话直达时待身份验证后准备聊天视图。主动访问直接加载目标模块，侧栏悬停和聚焦不再预测目标。设置页仍恢复上次位置。独立复述页的 [应用层视图](src/app/retelling-session-route.tsx) 与采集逻辑一同加载，继续在离开前等待 drain。
- [异步视图](src/components/ui/async-view.tsx) 按模块共享加载请求及结果。调用方负责 props、身份校验和状态。后台失败只释放在途请求，用户首次访问重新尝试。前台导入失败可局部重试，旧资源失效时提示用户保留输入后手动刷新。页面渲染异常由原有错误边界处理。
- [消息渲染器](src/components/assistant-ui/elements/async-markdown-text.tsx) 在出现正文或推理时立即加载，也可由空闲队列提前准备，保留 Mermaid 原有的延迟计算。[编辑器](src/components/markdown/async-markdown-editor.tsx) 和专属样式由知识库详情与知识文档面板共用。详情页脚本与编辑器并行下载。生成面板仅在进入编辑分支时使用编辑器。知识库等待创建和初始只读状态同步完成才允许提交。

[工作区预加载](src/app/workspace/workspace-preload.tsx) 仅在已验证的匿名或正式工作区内运行。页面通过 [PageReadyContext](src/components/workspace/page-ready.ts) 报告当前目标就绪。聊天等待输入框可用，恢复历史还需末条消息进入视口且内容模块已加载。知识库、复述和设置使用页面现有的数据及编辑器状态。遮罩、重定向与已离开的页面不能启动队列。首次就绪后不再跟随导航重建队列。

[空闲队列](src/app/workspace/idle-preload.ts) 每次空闲最多调度两个应用加载器，整批结束后再申请空闲，缺少空闲 API 时延迟 200 ms。页面隐藏、身份复核、离线或节省流量时暂停。Scope 释放时清理回调和监听器，已发起的导入允许完成。性能标记 `web-idle-start` 与 `web-idle-end` 记录首次派发和全部结算，结束标记不保证每项都成功。

清单覆盖全部异步业务页面、会话列表、消息渲染器、编辑器和 Mermaid 公共入口。后台仅导入代码和样式，不挂载页面、请求业务数据、绘图或采集音频。详情和编辑器在队列中独立计数。第三方内部的语言包、图表和 WASM 由库自行加载，实际 HTTP 并发可能高于两项。

## 当前依赖方向

箭头表示源码引用。应用组装层可以使用业务功能和共享能力。业务功能可以使用共享能力，不能引用应用入口。共享组件、共享 Hooks 和基础库不能引用功能或入口。第三方包与仓库内业务契约分开看待。

### chat 内部边界

[现行规则](scripts/architecture/rules.mjs)只允许下表列出的 chat 内部跨目录引用。同目录内仍须避免文件循环。表中的允许范围不代表每条引用都已存在。

| `features/chat/` 子目录 | 职责                                      | 可直接引用的其他 chat 目录                               |
| ----------------------- | ----------------------------------------- | -------------------------------------------------------- |
| `pages/`                | 路由页、加载状态、对话与文档双栏组装      | `components`、`conversations`、`integrations`、`runtime` |
| `runtime/`              | 运行时挂载、传输、活动视图与业务组件连接  | `components`、`conversations`、`messages`                |
| `components/`           | 聊天业务 UI、模型选择、历史分页和操作注入 | `conversations`、`messages`                              |
| `integrations/`         | 协调会话与外部功能，例如知识文档          | `conversations`                                          |
| `conversations/`        | 列表、导航、草稿、运行记录和会话操作      | `messages`                                               |
| `messages/`             | 历史页结构、消息路径和可展示消息转换      | 无                                                       |

聊天组件需要调用运行时操作时，由 `runtime/` 向下传回调。会话层维护运行记录，具体运行时通过注册与卸载接入，避免会话层反向依赖运行时实现。

### 跨功能协作

当前生产源码中有以下跨功能直接引用。此表描述已有用途，新增模块关系需要单独决策。

| 当前方向               | 现有用途                                       |
| ---------------------- | ---------------------------------------------- |
| `chat → settings`      | 读取模型选项、展示可选模型、刷新选项           |
| `chat → knowledge-doc` | 接入文档 Provider、会话内展示和侧面板          |
| `settings → auth`      | 读取会话、编辑账户、修改密码及复用密码输入控件 |

其他功能不得导入 chat 内部实现。需要连接两个功能时，先查应用层或现有集成层能否传递数据和操作。例如 [KnowledgeDocBridge](src/features/chat/integrations/knowledge-doc-bridge.tsx) 将当前会话映射为文档上下文，新对话草稿传入 `null`。文档模块通过回调请求打开面板，[ChatPage](src/features/chat/pages/chat-page.tsx) 管理面板的展开状态。聊天页和知识文档面板头部共用收起回调。收起只改变分栏，不销毁编辑器或放弃生成。确认、保存和放弃操作由对话卡片提供。

知识文档上下文按工作区身份和会话管理生成、确认、放弃及草稿，提供 `blocksSend`。右侧面板负责预览和编辑，确认、保存和放弃生成等工作流操作集中在对话卡片。聊天层仅对匹配的会话限制发送与对应 slash 命令。通用对话组件分别接收 `canEditInput` 和 `canSend`，工作流期间仍可编辑聊天草稿。欢迎推荐填入遵守编辑限制，发送按钮、键盘、回复后追问和编辑提交共用发送限制，工作流结束后由用户主动发送。

知识文档卡片按当前生成步骤读取运行记录中的 `generationModels`。服务端在任务启动时绑定大纲和正文的模型与思考强度，卡片无需读取工作流设置。卡片、设置和会话模型选择器共用 [思考强度标签](src/lib/reasoning-labels.ts)。

[AI 服务](src/features/settings/ai-services.tsx) 是首次进入设置时的默认页。高级配置保留模型、语音和搜索三个独立地址。主表单和分项服务通过 [useAiServices](src/features/settings/use-ai-services.ts) 读取同版本设置并提交。模型管理沿用独立表单，平台预置与凭据引用取自服务端。只有有效工作区返回的设置可刷新模型选项。分供应商草稿和密钥只留在当前编辑页，离开、取消或切换身份时丢弃，冲突及提交结果不明时先重读，不自动重试付费请求。

[复述概览](src/features/retelling/overview-page.tsx) 按本地日期、时区读取工作区文档、草稿和完成记录。筛选仅作用于文档列表。准备面板按需读取语音服务和默认模型配置，设置写入仍由设置页负责。恢复已有草稿直接打开会话。历史弹窗按会话读取逐轮报告和对应的转写快照，概览仅使用最终报告摘要与状态计数。请求随 Scope 或视图释放取消，路由负责组装侧栏开关、桌面边距和会话跳转。

[独立复述页](src/features/retelling/room-page.tsx) 由已登录工作区的 `/retellings/$sessionId` 路由组装，保留工作区遮罩和桌面标题栏边距，外壳只在此处隐藏侧栏。路由在离开前等待 [useRetelling](src/features/retelling/use-retelling.ts) 完成 `drain()`。每个会话和 Scope 独占录音控制器，恢复草稿只读取服务端快照。用户主动开始后，[转写连接](src/features/retelling/stream.ts) 依据 Scope 来源与身份握手，收到 ready 后才采集。暂停和封段先冲刷残帧，再等待 stopped。断线后清除临时字幕并重读草稿，卸载或 Scope 失效立即中止复述页持有的请求、连接和采集。

[字幕与纠错](src/features/retelling/transcript.tsx) 区分临时文字和服务端已确认的整段转写。控制器按转写版本合并确认事件，按会话版本提交纠错与查阅偏好。连续切换查阅方式时串行保存最新选择，阅读面板独立维护滚动位置。原文使用静态 Markdown 渲染，禁用原始 HTML、外部图片加载与链接跳转，大纲从 Markdown 标题节点提取。

复述页在纠错弹窗打开时禁用评估和结束。控制器先等待录音封存，再按转写版本复用或请求报告，按需补读历轮转写快照。关闭[评估弹窗](src/features/retelling/assessment-dialog.tsx)会停止前台等待，保留草稿。选择「转到后台」时，弹窗关闭，页面和原文滚动位置保留。用户主动继续复述时新增录音片段，沿用上一轮报告的追问。[结束弹窗](src/features/retelling/finish-dialog.tsx)只允许确认最新转写对应的最终报告，完成后返回概览重新读取统计。记忆待同步时，历史弹窗只用原最终报告和转写版本重试。

[后台评估](src/features/retelling/assessment-provider.tsx) 挂在已登录工作区内，由应用层注入会话导航。录音封存完成后，用户可将正在进行的评估请求交给工作区，离开复述页后仍能收到结果。任务按会话区分，等待期间只限制该会话的录音、纠错、评估与结束操作。工作区保留应用内通知，点击后按会话和报告 ID 打开对应轮次。在原页面只合并相同转写版本的报告，避免覆盖阅读状态。请求和通知受当前 Scope 限制，刷新后不恢复通知，报告仍以服务端记录为准。

复述功能内的 [audio](src/features/retelling/audio/capture.ts) 在用户主动录音时获取麦克风，使用本地 AudioWorklet 输出单声道 16 kHz PCM16LE。调用方在正常暂停时等待 `stop()` 交付残帧，在取消或工作区释放时通过 `AbortSignal` 立即丢弃待发帧。采集模块负责关闭音频上下文和所有轨道，设备断开或处理器异常通过 `interrupted` 通知调用方。音频不落盘，模块不持有转写连接与复述记录。

## 品牌吉祥物

[mascots](src/components/mascots/) 集中维护思考、阅读和倾听三种形象。每个组件只绘制装饰性 SVG，通过 `className` 接受外部样式，用 React 的 `useId` 隔离渐变和图形引用。欢迎区、知识库、复述概览和录音页分别决定所用形象、尺寸、位置和背景。组件不读取业务状态或引用功能目录。

## 对话 UI 与欢迎页复用

对话区与知识文档面板共用 [ScrollViewport](src/components/ui/scroll-viewport.tsx)，各自管理滚动条的显隐。面板提供滚动容器，内嵌的 Markdown 编辑器关闭自身滚动，避免出现双滚动条。

`components/assistant-ui/` 是独立的对话 UI 模块，边界覆盖 `elements/`、`hooks/` 和 `utils/`。生产代码仅直接依赖模块内部、第三方库、`components/ui/` 和 `lib/utils` 的 `cn`。不能从业务功能、工作区、其他产品组件或契约包获取策略、类型、常量或样式。

- 聊天层通过 ThreadComponents.ProcessGroup 注入 ChatProcessGroup，负责按组读取消息、统计调用和组合摘要。共享层负责分组、时间线和局部展开状态，web-source.aui.tsx 定义来源展示类型。聊天层适配工具数据并传入来源，展示组件不引用业务类型。
- ChatTool 通过 ThreadComponents.ToolFallback 接入。聊天层识别工具、解析输入和结果、转换状态，保留通用工具的审批与中断操作。WebSearch 和 WebFetch 只接收展示属性，复用 WebSourceLink，不读取聊天上下文。
- 匿名和正式工作区共用 [Composer](src/components/assistant-ui/elements/composer.aui.tsx)、[ThreadSuggestions](src/components/assistant-ui/elements/thread-suggestions.aui.tsx) 与产品欢迎标题。聊天层为匿名账号提供三条静态推荐，不请求生成。正式账号沿用动态推荐，主动登录后的首次挂载跳过生成。点击或键盘激活欢迎推荐只填入完整问题并聚焦当前输入框，由用户编辑后主动发送。回复后的追问仍使用原发送行为。
- [Assistant](src/features/chat/components/assistant.tsx) 负责组装。通过 `ThreadComponents` 提供欢迎区、模型选择和用量等插槽，通过 `ThreadActions` 提供编辑、分叉和斜杠命令。命令定义在 Web 的 `lib/slash-commands.ts`，对话 UI 无需知道知识文档的业务流程。
- 知识文档命令和卡片一起显示在执行命令时的最后一条可见消息之后。聊天层的 `KnowledgeDocTail` 优先使用服务端锚点，实时回复的 ID 尚未与历史记录对齐时回退到该次运行的客户端锚点。旧记录若指向用户提问，且同轮有回复，则显示在该轮最后一条回复之后。编辑操作仍只针对最后一条用户消息。
- [ConversationRuntimeSlot](src/features/chat/runtime/conversation-runtime-slot.tsx) 解析上下文上限。草稿优先采用已选模型配置，其次使用模型默认配置。已有会话读取自身上限。缺失时统一使用契约默认值。
- [上下文用量](src/components/assistant-ui/elements/use-context-usage.ts) 读取最新回复最后一步的输入和输出 token，生成中保留上一轮读数。服务端随消息保存这两个计数，重载时若回复已被整理则从历史响应中移除过期计数。缺少有效计数时，组件通过 `Assistant` 注入的回调请求 `/context/usage`，按未整理消息和观察笔记的 token 总数估算。切换会话或收到新回复时取消旧请求。手动和自动整理成功后用返回的估算值更新运行时消息的 `contextEstimate`，直到新回复提供新的用量。
- `Assistant` 将工作区遮罩映射为 `Thread.overlaysDisabled`。图片预览和上下文用量面板在模块内读取该值，避免通过 Portal 显示在被遮罩的工作区之外。

## Markdown 阅读与编辑

- 对话区用 Streamdown，知识文档生成面板和知识库用 `components/markdown/MarkdownEditor`。两者共享 `globals.css` 的主题变量，彼此不引用。知识库详情使用 `comfortable`，生成面板使用 `compact`。密度只控制编辑器内部的标题、行高和段距等排版，切换时保留同一实例。聊天消息的阅读列和排版独立。编辑器保留 Crepe 的编辑能力，`markdown-editor.css` 只适配编辑器内的 ProseMirror、CodeMirror 和公式等节点。入口决定边距和垂直滚动容器，宽表格、公式和代码在块内横向滚动。
- 每次编辑器挂载独占一个 DOM 宿主。若初始化前已经清理，跳过创建。若创建尚未完成，先移除宿主和监听，等待创建结束再销毁该实例。旧回调不能更新当前文档的内容或就绪状态。
- 文档身份、草稿、保存和失败恢复由功能入口管理。知识库用去除扩展名的文件名作为导入文档的初始名称。列表与详情导航栏共用行内改名输入框，名称与正文分别保存。详情页保留正文首标题，目录仅展示正文中的标题，阅读进度由详情页计算。快捷保存、取消和返回前通过编辑器句柄同步最新输入，显式放弃修改时重建干净的编辑会话。同一文档切换只读状态时保留编辑器实例，借助 CodeMirror 扩展同步已有代码块的只读状态。两个入口都用 `flushOnBlur`，在正文或嵌套代码编辑器失焦时同步尚未发布的输入。
- 升级 Crepe 时运行 `pnpm --filter web test markdown-editor mermaid-host mermaid-preview`。验证 PreviewPanel 清洗后仍保留纯文本标记，重新写入预览时不覆盖相邻挂载点，原生预览按钮和源码显隐状态保持同步。另在浏览器检查窄屏、深浅主题、滚轮、全屏和编辑后立即保存。

### Mermaid 图表

- 聊天入口由 `Assistant` 注入 `ThreadComponents.Mermaid`。对话 UI 只识别 Mermaid 代码围栏，传递源码、闭合状态、虚拟列表滚动信号及估算的观察距离。流式输入按原始分块判断闭合，普通代码仍用 Streamdown 默认组件。知识文档通过 [预览 Portal](src/components/markdown/mermaid-preview.tsx) 直接复用 [MermaidBlock](src/components/markdown/mermaid/block.tsx)，保留 250 ms 编辑防抖。缩放、全屏、编辑和错误状态属于当前块，遮罩关闭浮层，预览结果不写入 Markdown。
- 工作区内的 [MermaidProvider](src/components/markdown/mermaid/provider.tsx) 为每个 Scope 创建一份[运行时](src/components/markdown/mermaid/runtime.ts)。先同步查内存，可见、附近或主动查看时再查 IndexedDB。附近范围在聊天里按列表 `overscan` 与预估消息高度的乘积计算，当前上下各 960 px，知识文档上下各 300 px。同键请求合并。滚动时允许命中缓存，暂缓普通冷图计算。主动查看优先于静止可见图，附近图等空闲。最后一个消费者离开时取消等待任务。排查延迟先看 [可见性和停滚信号](src/components/markdown/mermaid/visibility.ts)，再看队列和存储。
- 所有账号共用已生成的图表，按服务 origin、规范化源码、实际主题、引擎和配置版本区分。深浅主题按需生成。页面内存合计上限 16 MiB，[IndexedDB](src/lib/storage/mermaid-store.ts) 的 `feynman-mermaid` 库合计上限 256 MiB。v2 升级时重建旧缓存，主键为 `[origin, key]`，不保存账号标识。两层按字节核算，超限后按最近使用时间淘汰至 80%。
- 退出和切换账号保留两级缓存，关窗保留持久缓存。SVG 可能包含图表文字。Scope 失效时仅取消所属任务、订阅和未完成的读写并关闭连接，旧任务不得修改共享结果。认证层不依赖图表存储。存储不可用时仍可渲染。
- 仅实际计算时动态导入 [Mermaid 引擎](src/components/markdown/mermaid/engine.ts)，初始化和绘制全局串行。生成和读回的 SVG 均经[校验与净化](src/components/markdown/mermaid/svg.ts)，用独立 Blob URL 展示和导出，替换或卸载时回收。升级引擎或变更主题、布局、净化规则时同步更新 [缓存版本](src/components/markdown/mermaid/cache.ts)。运行 `pnpm --filter web test mermaid` 和 `pnpm --filter web exec node scripts/mermaid-store.browser.mjs`，并按[验收记录](../../docs/superpowers/plans/2026-12-19-mermaid-rendering.md#执行与验收记录)复测回看和滚动。

## 状态和生命周期

### 身份与工作区

[Session](src/features/auth/session.ts) 管理身份验证和工作区的 [Scope](src/lib/workspace.ts)。Scope 包含服务来源、用户、身份类型、工作区代次和取消信号。明确无会话时使用 `signedOut`，区分首次进入、使用中失效、创建失败。匿名与正式工作区均使用 `ready`。两次身份查询必须一致。游客工作区失效时清理本地位置。公共服务查询由 lib/http/public-services 发起，匿名请求使用当前 Scope，403 和 429 不触发换户。释放工作区会中止旧信号，新工作区按 `epoch` 重新挂载，避免跨用户复用会话和交互状态。Mermaid 的已完成图表按上节规则共享。

[工作区生命周期](src/app/workspace/use-workspace-lifecycle.ts) 按已提交的路由精确判断入口。首页、新对话、知识库与复述列表、设置索引和外观页在确认无会话后调用 `Session.ensureAnonymous`。私有详情、受限设置或使用中失效时先提示登录，可明确返回首页体验。主动退出结束后回首页建立新的匿名工作区。普通身份复核遮罩保留工作区，换户时按新代次重建。

- `verify` 不发起建号。Session 合并同一在途操作，在身份锁内检查待退出标记、复读会话，再按需向 `/guest-sessions` 发送空 JSON 对象。建号结果由实际 Cookie 和身份查询确认。超时、未保存 Cookie 或冲突只做对账，不自动重复写入。缺少 Web Locks 时同页仍能合并，跨页以复核结果为准。
- 建号不依赖公共模型、绑定或额度。匿名工作区按需读取公共服务能力，实际创建对话时由服务端检查。未发出消息的建对话失败会保留可编辑文本，用户已输入新内容时保留原文供复制。跨账号不移交或发送草稿。复述录音中的登录先等待收尾。
- Web 页面重新可见时立即遮罩复核。桌面端从窗口失焦或页面隐藏开始计时，连续离开满 60 分钟后，在窗口可见且获得焦点时静默复核。核验期间允许继续查看和操作已有工作区，网络暂时异常时每分钟重试，确认过期或换户后释放旧作用域。
- 启动、页面恢复（`pageshow`）、跨窗口身份通知、受保护请求返回 401 或 `409 identity_changed` 时仍执行阻塞式核验，优先于静默复核。

- 普通 HTTP 的路径、方法、请求和响应由 Agent 路由定义。[RPC 客户端](src/lib/http/rpc.ts) 仅以 `import type` 引用 `@agent-rpc`，功能 API 使用 `workspaceClient(scope)` 或 `publicClient(origin)`。共享的 Web 类型通过 [rpc-types.ts](src/lib/http/rpc-types.ts) 按操作和状态码推导，组件无需重新定义 DTO。禁止运行时导入 Agent 实现。
- `pnpm typecheck:web` 先生成 `apps/agent/.rpc`。`pnpm dev` 会监听声明变化。Vite 构建会擦除类型导入，Web 自托管镜像无需后端源码。运行时由服务端校验普通 JSON，复述 WebSocket 由接收方按共享 Zod 协议校验。聊天流沿用 `AssistantChatTransport`，Better Auth 托管操作沿用原生请求。
- 受身份约束的请求使用 [workspaceFetch](src/lib/http/workspace-fetch.ts) 等工作区感知的请求路径，保留来源校验、用户标识及调用方取消信号。异步结果写回前确认所属工作区仍有效。
- [位置存储](src/lib/storage/workspace-storage.ts) 按来源、用户和用途隔离会话与设置位置。会话位置使用 localStorage，设置位置使用 sessionStorage，失效的 Scope 不再写入。

### 聊天运行时与路由

[WorkspaceProviders](src/app/providers/workspace-providers.tsx) 在工作区内组合会话、知识文档和运行时视图。[ConversationsProvider](src/features/chat/conversations/conversations-provider.tsx) 协调会话列表、选中会话、历史页、切换与运行记录。

[ChatRuntimeHost](src/features/chat/runtime/chat-runtime-host.tsx) 保持活动、已预留或正在生成的运行时挂载。注册表持有运行记录，Slot 只负责绑定实例并在清理时释放该次绑定。释放在微任务内核对绑定身份，同轮重绑不会清除新实例。工作区取消时立即清空记录和预留并取消运行，Provider 真正卸载时执行兜底清理。页面通过 [useChatRuntimeViewRef](src/features/chat/runtime/chat-runtime-view-context.tsx) 注册视图目标。只有 `runtimeKey` 匹配的 Slot 才通过 Portal 渲染到该目标。因此切换页面不需要重建正在生成的运行时，也不会把另一个会话的内容投到当前页面。游客编辑提交前由 Slot 暂存消息，明确拒绝时恢复原回复及编辑内容。请求结果不明时按会话和消息 ID 读取历史，只允许当前 Scope 的最后一次请求更新视图。

## 检查范围与演进

[测试公共配置](src/test/setup.ts) 默认对 Testing Library 的 render 和 renderHook 启用 StrictMode。测试应覆盖清理后重建和旧响应晚到。读取可以取消重启，写入和计费请求按用户意图核对实际发出次数。

**已执行的约束。** [ESLint](eslint.config.mjs) 提示直接违规。[依赖图检查](scripts/architecture/dependency-graph.ts)解析生产源码中的静态可识别引用，包括类型、重导出和字符串字面量的动态导入，检查文件、功能模块及 chat 职责目录的循环，以及现行方向约束。模块内传递的业务策略仍需要审查接口和调用方。

**已知例外。** [Dialog](src/components/ui/dialog.tsx) 和 [Tooltip](src/components/ui/tooltip.tsx) 内部仍读取工作区遮罩。对话 UI 使用它们会间接接触该状态。当前独立性规则限制的是直接引用。新增基础控件不要仿照这条路径，应由上层提供所需能力。

**演进目标。** 业务模块间采用受控单向依赖，按白名单和明确的公开入口协作。目前仍存在直接引用功能内部文件的情况，尚未全面实施跨功能白名单、公开入口限制或共享组件分层检查。不得将已有深层路径当作新增依赖的许可。

新增业务模块、调整职责或改变依赖方向前，先核对所有者、既有调用方、反向路径和迁移影响。明确获准的协作范围，再同步更新本文与受影响的项目约定。改变自动检查需单独确认。

### 游客资料与导出

复述路由把选材请求交给知识库路由。知识库按需加载示例，用户选定后走原有 Markdown 校验和导入请求。复述模块无需依赖知识库模块。下载统一使用 `src/lib/download-markdown.ts`，各页面在下载前检查当前工作区和文档版本。公共服务提示由业务层传入，通用展示组件不查询账号与配额。

### 窄屏与账号切换

当可用宽度不足以并排显示 200 像素的会话栏和 360 像素的正文时，AppShell 将同一会话栏放入对话框。会话栏切换不重新挂载正文。WorkspaceGate 用已经匹配的路由判断是否可以挂载下一工作区，并统一处理索引路由末尾的斜线。仅观察 location 会在旧 Outlet 仍可见时提前发出文档访问请求。

### 可选诊断

入口为每个页面或窗口创建一个 app/telemetry/runtime，管理部署配置、当前工作区绑定与唯一平台适配器。浏览器仅读同源配置，桌面仅读主进程桥。监控已启用且配置有效时，运行时自动加载对应适配器。功能层只消费 lib/telemetry 的安全摘要接口，不读取部署参数或加载厂商 SDK。默认空实现直接丢弃，不回放。

浏览器的诊断模块动态加载 @arms/rum-browser。仅桌面目标解析 virtual:rum-renderer 到 desktop 安装的 Electron 浏览器子入口。配置桥先订阅主进程的停用通知，再读取一次配置。桌面事件通过厂商 IPC 传递，主进程再次检查窗口、来源和白名单。两个目标均在 SDK 的 fetch 钩子前排除非业务路径与可重定向请求。

桌面主进程关闭 SDK 的自动 PV 采集，避免重复计算首屏。浏览器和桌面渲染端在诊断启用后记录当前页面，并订阅 TanStack Router 的 `onResolved`。仅路径变化时新增 PV，查询参数变化和重复通知不计。每次访问使用独立随机标识，出站只保留路由模板。适配器保留最近 64 次访问的标识、模板和开始时间，按事件携带的视图或桌面请求开始时间还原归属。无法匹配时标记为 `unknown`。停用时取消订阅。

### 复述诊断

启用遥测且录音入样时，复述控制器为每次开始或继续创建独立的诊断对象。仅在协商到 v2 后，通过 ready 获取后端操作号，stop 附带限定字段的快照。业务状态和计费不依赖快照。后端仍创建根 Trace，客户端通过操作号关联 RUM 事件，不传递追踪父上下文。

采集模块保持原有职责。权限查询经当前平台的只读接口，失败返回 unknown。字幕组件在本次非空内容提交后提供显示证据，最终事件在尾句处理后结算。停用或切换身份后禁止继续上报。Web 和桌面共用字段投影，桌面主进程再次验证。禁止将音频、字幕、设备名、业务 ID 和异常原文写入诊断。
