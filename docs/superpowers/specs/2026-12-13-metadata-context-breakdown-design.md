# 官方 Usage 驱动的上下文用量组件设计

- 日期：2026-12-13
- 状态：待批准
- 关联原型：`docs/superpowers/prototypes/context-usage-redesign.html`

## 背景与意图

当前 `ContextUsageIndicator` 通过 `GET /context/usage` 轮询观察记忆状态，向用户暴露了“待压缩消息、观察笔记、尚未压缩”等内部心智模型。用户希望只看到一个简单指标：当前会话给模型 API 发送的内容占用了多少 token。

assistant-ui 官方 usage metadata 已经包含模型输入、输出等 token 数据，可以直接从 runtime 消费，无需额外 GET。Mastra 的 `handleChatStream` 支持 `messageMetadata`，当前安装版本无需升级即可附带官方 usage。

本次改造删除自定义 `contextUsage` metadata 和 `/context/usage`，UI 只展示官方 usage 总量，同时通过安全阈值和主动压缩兜底降低模型超窗风险。

## 目标

- 前端从 assistant-ui runtime 的助手消息 metadata 读取官方 usage。
- 上下文用量按最新一步的 `inputTokens + outputTokens` 计算，不跨消息、不跨 step 累加。
- 只展示百分比、缩写总量、整体进度条和压缩按钮，不展示系统提示词、工具、对话等分项。
- 新会话或没有有效 usage metadata 时展示全 0 状态。
- 删除 `/context/usage` 服务端路由、前端 API 和相关测试。
- 将 Mastra 观察阈值设置为用户配置上限的 80%，预留估算误差和输出空间。
- 每次回复结束后检查官方 usage；若已超过配置上限且观察记忆未在压缩，则主动压缩一次。
- 保留手动压缩、加载状态、错误反馈和 Mastra 自带的超窗恢复。

## 非目标

- 不升级 assistant-ui、AI SDK 或 Mastra。
- 不采集或展示系统提示词、工具、Skills、对话等分项 token。
- 不使用本地估算数据冒充官方 usage。
- 不改变 `/context/compact` 的压缩算法和返回结构。
- 不在 metadata 缺失时回退到 GET 轮询。
- 不保证绝对不超窗；主动压缩用于降低概率，Mastra 超窗恢复仍是最后兜底。

## 方案与取舍

### 方案 A：只使用官方 usage（采用）

后端在 finish metadata 中附带官方 `usage` 和 `steps`。前端从最新助手消息的最后一步计算 `input + output`，阈值来自会话配置。

优点：数据来源统一、语义简单、无需自定义 usage 快照或 GET 链路。缺点：无法展示分项占比；多 step 必须正确选择最新一步。

### 方案 B：官方 usage + 自定义 `contextUsage`

同时附带观察记忆快照。

优点：可保留更多内部状态。缺点：继续暴露内部心智模型，形成双数据源，且本地估算与官方 usage 可能不一致。

### 方案 C：保留 GET 轮询

metadata 缺失时请求 `/context/usage`。

优点：兼容旧会话。缺点：违背简化链路的目标，也增加请求与同步成本。

最终采用方案 A。

## 数据契约

### 聊天 finish metadata

```ts
type ChatMessageMetadata = {
  usage?: LanguageModelUsage
  steps?: Array<{
    usage?: LanguageModelUsage
    modelId?: string
  }>
}
```

- `steps` 按模型调用顺序追加，每步保留官方 usage。
- finish 顶层 `usage` 保留 Mastra 的 `totalUsage`，供官方 runtime 能力使用。
- 前端展示优先读取 `steps` 最后一项；没有有效 steps 时按零用量处理，不使用累计 `totalUsage` 冒充当前上下文。

### 上下文用量计算

```ts
const latestStep = steps.at(-1)
const used = (latestStep?.usage?.inputTokens ?? 0) +
  (latestStep?.usage?.outputTokens ?? 0)
```

- 只接受非负有限数值。
- 用户消息、无 usage 的助手消息和损坏 metadata 不参与展示。
- 没有有效 usage 时，组件展示 `0%`、`0 / 0`，压缩按钮禁用。

### 阈值来源

- 阈值来自会话运行配置中的 `contextUsageLimit`。
- `null` 表示使用观察记忆默认值 `128K`。
- 新会话尚未创建线程、没有 usage metadata 时，展示阈值 `0`，不猜测配置。
- 前端不再读取 `ContextUsage` 快照。

## 安全阈值与主动压缩

### Mastra 安全阈值

`toMemoryOptions` 将配置上限转换为观察记忆阈值：

```ts
messageTokens = Math.floor(contextUsageLimit * 0.8)
```

- 配置上限为 `null` 时保持观察记忆默认值，不额外乘算。
- 展示和主动压缩判断仍使用用户配置上限，不使用 80% 后的内部阈值。

### 主动压缩兜底

每次助手回复 finish 时：

1. 从最新一步官方 usage 计算 `input + output`。
2. 若结果大于或等于配置上限，读取 `ContextService` 状态。
3. 若当前未在压缩且仍有可压缩内容，调用一次 `ContextService.compact`。
4. 每条回复最多触发一次；压缩失败只记录，不破坏聊天流。
5. 手动压缩仍使用 `/context/compact`。

## UI 设计

### 触发入口

- 保留环形按钮和百分比提示。
- 低于 80% 为普通色，80% 以上为警告色，100% 为危险色。
- 零用量时仍展示触发器。

### 弹层

- 顶部：标题“上下文用量”、辅助说明“当前会话预计占用”、大号百分比、缩写总量。
- 进度条：只表示 `used / limit`，不表示组成比例。
- 不展示 headroom、分项列表、“尚未压缩”或观察记忆状态。
- 底部保留低强调的“整理上下文”按钮。

### 状态

- 零用量：`0%`、`0 / 0`，压缩按钮禁用。
- 正常 / 高用量：展示最新官方 usage 总量和阈值。
- 压缩中：按钮禁用并显示加载状态。
- 手动压缩成功：显示成功状态；官方用量数字等下一轮模型回复后更新，不用本地估算冒充。
- 手动压缩失败：保留当前官方用量并展示错误。
- 主动压缩失败：不影响已生成的回复，也不改变当前展示。

## 验证要求

- 后端测试覆盖官方 `usage` 与 `steps` metadata、最新一步选择、80% 安全阈值、主动压缩触发与失败透传。
- 前端测试覆盖最新助手消息选择、多 step 取最后一步、无效 metadata 回退全 0、缩写格式化、零阈值和压缩交互。
- 路由测试确认 `/context/usage` 不再注册，`/context/compact` 保持可用。
- 组件测试只验证行为与可访问 meter，不断言文案、尺寸、颜色或 className。
- 浏览器验证确认不再产生 `/context/usage` 请求，弹层符合原型，零用量、高低用量、压缩中和深浅色状态正常。
- 完整运行 `pnpm test`、`pnpm typecheck` 和 web build。
