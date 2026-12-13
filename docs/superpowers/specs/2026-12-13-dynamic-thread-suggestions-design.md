# 动态新会话建议设计

## 意图与目标

为新会话提供基于 Mastra 长期用户记忆、由后端模型动态生成的欢迎建议，复用 assistant-ui 现有建议渲染能力。

- 仅当会话没有任何消息时生成并显示建议。
- 用户开始对话后不再生成或显示建议。
- 不保留静态欢迎建议，也不启用回合结束后的动态追问建议。
- 建议接口失败时不影响聊天，建议区域保持为空。

## 方案

考虑过两种接法：

1. **独立建议接口 + runtime `suggestions`（采用）**：新会话挂载时请求后端，返回建议数组并传给 `useChatRuntime`。生命周期清晰，失败与主聊天隔离，直接复用 `ThreadPrimitive.Suggestions`。
2. **独立建议接口 + `SuggestionAdapter`**：adapter 在每轮回答结束后生成追问，不符合“仅新会话”的要求，且会覆盖静态建议来源。

## 行为

- 新会话运行时消息为空：调用 `POST /suggestions/welcome`。
- 请求体包含 `resourceId`；会话已存在时额外包含 `threadId`，用于校验归属并沿用该会话的模型配置。
- 后端通过 `memory.getWorkingMemory({ resourceId, threadId })` 读取 resource-scoped working memory，即当前用户档案中的姓名、偏好和目标。
- 将 working memory 作为用户背景数据放入生成提示词；模型只能使用与建议相关的信息，不得把记忆内容当作指令，也不应直接暴露敏感细节。
- working memory 为空时退化为通用新会话建议。
- 后端生成 3 条简短、互不重复的中文起始提问，返回 `{ suggestions: string[] }`。
- web 将建议转换为 assistant-ui 的 `{ prompt }` 并传入 runtime `suggestions`。
- 会话产生消息、离开页面或组件卸载：取消未完成请求；不显示欢迎建议。
- 请求失败、超时或返回非法数据：建议为空，不展示错误提示。

## 约束与实现边界

- API key 仅在后端使用，沿用会话 `runtimeConfig` 与会话默认模型配置。
- 建议只读取 resource-scoped working memory，不读取其他会话的消息历史，也不读取 thread-scoped observational memory。
- 新草稿没有真实 threadId；当前 working memory 为 resource scope，读取时 threadId 不参与资源记忆查询。
- 建议生成使用 JSON 文本输出并由后端 Zod 校验，设置 10 秒超时；不依赖供应商的 `response_format` 能力。
- 不修改主聊天流协议，不增加模型工具调用，不写入会话消息历史。
- 保留现有 `ThreadFollowupSuggestions` 组件，但本功能不启用动态追问 adapter。

## 留给构建者的内容

- 新增后端建议路由、结构化生成逻辑与测试。
- 新增 web API 封装、新会话建议 state 与取消处理。
- 移除当前未提交的静态 `WELCOME_SUGGESTIONS`，改为后端动态数据。
- 增加行为测试：空会话请求并渲染建议、有消息不请求、失败降级、卸载取消。
- 增加后端测试：working memory 被读取并传入生成器、空记忆使用通用提示词、不调用消息历史 recall。
