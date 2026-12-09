# Mastra + Assistant UI 对话 Agent 设计

日期：2026-12-09

## 目标与原因

搭建一个本地可运行的技术验证项目，验证 Mastra Agent 的流式对话、工具调用和跨进程重启的长期记忆，并通过 Assistant UI 提供可操作的聊天界面。架构需要为后续嵌入 Electron 保留清晰边界，但本阶段不实现 Electron。

## 已选方案

采用前后端分离：

- `apps/web`：Next.js、React、TypeScript、Assistant UI，仅负责聊天界面和运行时。
- `apps/agent`：独立 Mastra TypeScript 服务，负责模型调用、工具、记忆和 LibSQL 持久化。
- 浏览器通过 `@mastra/ai-sdk` 的 `chatRoute` 兼容接口直接请求 Mastra，默认地址为 `http://localhost:4111/chat/personalAssistant`。
- 根目录使用 pnpm workspaces 和统一脚本同时启动两个应用，依赖版本统一记录在 `pnpm-lock.yaml`。

这是官方支持的集成方式，Agent 与 UI 的进程边界可直接映射到未来的 Electron 主进程 sidecar 与渲染界面。代价是本地开发需要两个服务，Electron 阶段还需处理端口、子进程生命周期和存储路径。

### 未选方案

- **Next.js 全栈 API Route**：当前启动更简单，但 Agent 与 Web 框架耦合，后续 Electron 迁移的边界较弱。
- **现在直接用 Electron + IPC**：最接近最终形态，但会把进程通信、打包和调试成本带入本轮验证，偏离当前目标。

## 功能范围

### 对话界面与完整会话管理

- 单用户聊天页面，侧边栏展示当前 resource 下的会话列表，主区域展示选中会话的消息。
- 支持流式文本、加载状态、错误状态和停止生成。
- 显示工具名称、参数、执行状态和结果，不把工具调用伪装成普通文本。
- 提供完整会话 CRUD：新建、列表、切换、重命名和删除；删除前需要确认，删除当前会话后选择下一会话或创建空会话。
- 同一时间只运行一个生成请求；新建、切换或删除会话前自动停止当前生成并等待请求收尾，避免流状态写入错误的会话。
- 用户停止生成时取消后续模型和工具工作；已完成的工具调用及已持久化的部分回复保留，未完成的工具调用标记为取消或失败。刷新历史后应与停止时的最终持久化状态一致。
- 新建会话由服务端生成新的 thread ID，同时保持同一个 resource ID，以验证跨会话用户记忆。
- 首轮对话后自动生成简短标题，手动重命名后不再被自动标题覆盖。
- 切换会话或刷新浏览器时，从 Mastra 持久化存储加载历史消息及工具结果，不依赖 localStorage 保存聊天内容。
- 浏览器本地只保存 resource ID、当前 thread ID 和界面偏好；会话、消息和长期记忆以服务端 LibSQL 为准。
- Mastra 服务提供会话列表、创建、读取消息、重命名和删除接口；所有接口校验 resource 归属，禁止跨 resource 访问。
- 不接入 Assistant Cloud。

### DeepSeek Web 工具

使用 DeepSeek 独立 Search & Fetch JSON API，封装为两个普通 Mastra 工具，使工具调用在 Mastra 和 Assistant UI 中可见；不使用 DeepSeek Chat 内置的 `deepseek_web_search` / `deepseek_read_url` server tools。

1. **web-search**：调用 `POST https://api.deepseek.com/v1/tools/search`，输入查询词、可选结果数量和原始问题，返回标题、URL、摘要、站点和发布日期等结构化结果。默认不请求正文，正文读取交给 `web-fetch`。
2. **web-fetch**：调用 `POST https://api.deepseek.com/v1/tools/fetch`，输入单个 HTTP/HTTPS URL，返回标题和 Markdown 正文。

约束与边界：

- 两个工具共用 `DEEPSEEK_API_KEY`，请求头为 `Authorization: Bearer <DEEPSEEK_API_KEY>` 和 `Content-Type: application/json`；密钥只存在于 Mastra 服务端，不下发到浏览器。
- Search 请求体为 `{ query, count, ori_question?, need_content: false }`，默认 `count: 5`；成功响应为 `{ results: [...] }`，结果映射 `title`、`url`、`snippet`、`summary`、`site_name`、`site_icon`、`date`、`rerank_score` 和 `authority`。
- Fetch 请求体为 `{ url }`，成功响应为 `{ title, content }`。
- 使用请求 schema 校验参数；查询词为 1–128 个 Unicode 字符，结果数量为 1–50，URL 最长 8192 字符且不得包含用户名或密码。
- 外部请求设置合理超时；仅对文档建议的 408、429 和 5xx 做有限重试，其他错误向 Agent 返回可理解的信息。错误响应按 `{ error: { message, type, param, code } }` 解析。
- Fetch 返回给模型并持久化的 Markdown 最多保留 50,000 个 Unicode 字符；超出时截断并返回 `truncated: true` 和原始长度，界面明确标记。不保存未截断的隐藏副本，本阶段不做分页读取。
- 工具结果保留来源 URL，界面可查看搜索结果和链接；不得虚构搜索或抓取结果。
- Search 和 Fetch 成功请求由 DeepSeek 单独计费，测试时控制调用次数；真实验收前需要用户确认所用 `DEEPSEEK_API_KEY` 已开通这两个端点。

### 长期记忆

- 使用 `@mastra/memory` 和 `@mastra/libsql`。
- LibSQL 使用本地文件数据库，默认放在项目数据目录；路径可通过环境变量覆盖，Electron 阶段可改为用户数据目录。
- 每次请求携带稳定的 `memory.resource` 和 `memory.thread`。
- resource ID 在浏览器 localStorage 中稳定保存，代表本地演示用户；thread ID 代表当前会话。
- 消息历史保存用户消息、Agent 回复和工具结果，进程重启后仍可使用。
- 启用 resource 范围的 Working Memory，保存用户明确提供的姓名、偏好和目标，使新 thread 也能回忆这些信息。
- 保留最近消息上下文；本阶段关闭向量语义检索和 Observational Memory，避免引入 embedder、额外模型费用及长上下文压缩变量。

长期记忆的验收标准是：告知 Agent 一个偏好，重启两个服务后，在同一会话及新会话中都能正确回忆；仅刷新页面或把偏好写进 localStorage 不算通过。

## 配置与约束

- 使用当前环境已有的 Node.js 24 和 TypeScript，包管理统一使用 pnpm。
- 聊天模型使用任意 OpenAI 兼容厂商：通过 `@ai-sdk/openai-compatible` 读取 `OPENAI_BASE_URL`、`OPENAI_PROVIDER_NAME`、`OPENAI_API_KEY` 和 `MODEL_ID`，默认指向 `https://api.openai.com/v1` 与 `gpt-4o-mini`；兼容端点可不配置 API Key。DeepSeek 仅作为 Web 工具服务，使用独立的 `DEEPSEEK_API_KEY`。
- 提供 `.env.example` 和中文运行说明，不提交真实密钥或数据库文件。
- Web 默认端口 3000，Mastra 默认端口 4111；Web 通过公开环境变量配置 Mastra 地址。
- Mastra CORS 仅允许本地 Web 开发地址，不开放任意来源。
- 工具只访问 DeepSeek Search/Fetch 官方端点，不直接抓取任意 URL，不访问本地文件系统、shell 或操作系统权限。
- 这是本地单用户验证。当前客户端可提交 memory ID；未来多用户或不可信客户端场景必须由服务端根据认证身份生成 resource ID。

## Electron 迁移边界

- Web 不实现 Next.js API Route，聊天请求全部指向可配置的 Mastra 服务地址。
- Agent 不依赖 Next.js，可独立构建、启动和测试。
- 所有持久化数据集中于 Mastra 存储配置，不散落在 UI。
- 后续 Electron 可加载 Web 构建产物，并管理 Mastra 子进程；届时再处理动态端口、优雅退出、数据库迁移和打包原生依赖。
- 本阶段不创建 Electron 主进程、preload、IPC 或打包配置。

## 非目标与反目标

- 不做生产级认证、多用户权限、云端同步和部署。
- 不做知识库、RAG、向量检索、长对话压缩、语音或多 Agent。
- 会话管理不包含搜索、置顶、归档、分享和批量操作。
- 不用前端状态冒充会话数据或长期记忆，不硬编码工具答案，不跳过真实模型及 DeepSeek 工具验证。
- 不为未来 Electron 需求提前增加抽象层。

## 测试与验收

- 单元测试覆盖 Search/Fetch 参数校验、请求体、认证头、结构化响应映射、超长正文截断、超时、有限重试和 API 错误；通过 mock 网络测试，不在自动测试中消耗真实额度。
- 测试会话创建、列表、归属校验、重命名、删除、历史读取，以及自动标题不覆盖手动标题。
- 测试 resource/thread 标识的持久化、会话切换与新会话行为。
- 运行类型检查、自动测试和生产构建。
- 启动真实服务并在浏览器验证：
  1. 发送普通消息能流式收到回复。
  2. 请求需要联网的问题，界面显示真实 `web-search` 调用及结果；要求读取其中某个链接时显示 `web-fetch` 调用及正文结果。
  3. 新建、切换、重命名和删除会话，刷新后列表、标题、历史消息和工具结果仍正确。
  4. 告知姓名或偏好，重启服务后仍能回忆；新建会话后，在同一 resource 下仍能回忆 Working Memory。
  5. 停止生成、生成中切换会话和删除会话后，历史记录保持一致，不出现跨会话写入。
  6. DeepSeek、模型请求失败或返回非法响应时有可理解的反馈，页面不崩溃。
- 最终说明已验证项目、未验证项目，以及运行所需的环境变量和 pnpm 命令。

## 留给实现者的决策

- 依据安装时的官方文档确定兼容的 Mastra、AI SDK 和 Assistant UI 版本及精确 API。
- 选择 Mastra Memory/Storage API 与自定义会话路由的具体映射，以及 Assistant UI 历史消息转换方式。
- 在不改变上述边界的前提下确定组件拆分、样式细节和测试文件布局。
