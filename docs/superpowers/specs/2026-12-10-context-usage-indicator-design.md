# 上下文用量与手动压缩设计

## 目标

在对话输入框右下角放一个环形用量 icon，直观表达「当前上下文离压缩还有多远」；点击后弹出用量明细，并能主动发起一次上下文压缩。

## 现状

- `apps/agent/src/mastra/memory.ts`：`lastMessages: 20`、`workingMemory`（resource scope）、`semanticRecall: false`、`observationalMemory: false`。
- 对话链路：前端 `AssistantChatTransport` 直连 Mastra 内置 `POST /chat/:agentId`（`@mastra/ai-sdk` v7），会话 CRUD 走自建的 `/conversations/*`（`conversation-routes.ts` + `conversation-service.ts`）。
- Composer（`components/assistant-ui/elements/thread.aui.tsx`）右侧只有语音与发送按钮；`ComposerExtra` 插槽在左侧（附件旁），没有右侧插槽。
- 已核对的 Mastra 能力（`@mastra/memory@1.42` / `@mastra/core@1.87`）：
  - `memory.omEngine: Promise<ObservationalMemory | null>`，仅在启用 Observational Memory（OM）后非空。
  - `om.getStatus({ threadId, resourceId })` 是纯读操作，返回 `pendingTokens`（未压缩消息 token）、`threshold`（触发压缩的阈值）、`record.observationTokenCount`、`effectiveObservationTokensThreshold`、`shouldObserve` / `canActivate` / `shouldReflect`、`bufferedChunkCount`、`record.isObserving` / `isReflecting`、`record.lastObservedAt`、`record.generationCount`。
  - `om.observe({ threadId, resourceId, force: true })` 立即执行一次压缩（一次模型调用）。
  - 模型上下文窗口总量：Mastra 对自定义 openai-compatible 模型不提供，只有 embedder 的 `maxInputTokens`。

## 范围

- 后端：开启 OM（阈值 6000）；新增 `/context/usage`、`/context/compact` 两条路由；`index.ts` 注册；补测试。
- 前端：`lib/api.ts` 增加两个请求函数；新增 `ContextUsageIndicator` 组件；`thread.aui.tsx` 增加 composer 右侧插槽；`assistant.tsx` 注入；补测试。

## 非目标

- 不消费流式 `data-om-status` 事件（不改聊天流协议）。
- 不展示「模型上下文窗口总量」。
- 不展示或编辑观察笔记正文。
- 不改 `lastMessages`、`workingMemory`、语义回忆配置。
- 压缩不删除界面上的历史消息（只影响发给模型的历史）。

## 方案选择

1. **自研摘要缓存并接管上下文拼装**：完全可控，但需要自己维护摘要存储、拼装与过期策略，改动远大于需求，不采用。
2. **只读展示（tokenx 估算 + 配置窗口）**：最省事，但没有真正的压缩动作，无法满足「主动压缩」，不采用。
3. **启用 Observational Memory（采用）**：Mastra 原生压缩，服务端已有 `getStatus` / `observe` 两个原语，只缺 HTTP 出口与 UI；代价是压缩会产生一次模型调用。

## 后端契约

OM 配置（`memory.ts`）：

```ts
observationalMemory: {
  model, // 复用 agent 主模型，避免 'auto' 依赖模型 ID 解析
  observation: { messageTokens: 6000, bufferTokens: false, maxRetries: 2 },
}
```

- `bufferTokens: false` 关闭后台异步观察：不产生额外后台调用，只有到阈值或手动点击才压缩，让「距离压缩」成为单一、确定性的预算。
- 观察阈值 6000；reflection 阈值保持默认 40000（demo 中基本到不了，仅作展示）。
- `createAgentMemory(storage, model)` 签名新增 `model`；`index.ts` 复用同一个 model 实例同时传给 Memory 与 Agent。
- 代价：到达阈值时压缩是同步的，该轮回复会多等一次模型调用。这是关闭后台缓冲的显式取舍。

`GET /context/usage?resourceId=<>&threadId=<>`

```json
{
  "usage": {
    "enabled": true,
    "messageTokens": 3420,
    "messageThreshold": 6000,
    "observationTokens": 0,
    "observationThreshold": 40000,
    "isCompacting": false,
    "canCompact": true,
    "lastObservedAt": null,
    "generationCount": 0
  }
}
```

- `canCompact = pendingTokens > 0 && !isCompacting`。
- 错误：400 缺 `resourceId`；404 线程不存在或不属于该 resource；503 OM 未启用。

`POST /context/compact`，body `{ resourceId, threadId }`

```json
{ "usage": { }, "observed": true, "reflected": false }
```

- 先校验线程归属，再 `om.observe({ threadId, resourceId, force: true })`，最后重新 `getStatus` 返回最新用量。
- `observed: false` 表示没有可压缩消息，前端提示「暂无可压缩内容」。

实现落在新文件 `apps/agent/src/server/context-routes.ts`，沿用 `conversation-routes.ts` 的写法（zod 校验、`registerApiRoute`、统一错误映射）。依赖注入 `getMemory: () => Promise<ContextMemory>`，`ContextMemory` 为结构类型：`{ getThreadById, omEngine }`，便于测试注入假实现。

## 前端

`lib/api.ts` 新增 `getContextUsage(resourceId, threadId)` 与 `compactContext(resourceId, threadId)`，复用现有 `request()` 与 `ConversationApiError`。

新组件 `components/assistant-ui/elements/context-usage.aui.tsx`：

- 28px ghost 图标按钮，图标用 `CircleGauge`，外层 SVG 环形进度（`stroke-dasharray`）。
- 颜色：`< 80%` muted-foreground，`>= 80%` amber，`>= 100%` destructive。
- 文案：`aria-label="Context usage: 57%"`、`title` 同义；数据未就绪或 `enabled=false` 时不渲染。
- 点击打开 `@base-ui/react/popover`，锚在按钮上方，宽度约 280px：
  - 标题「上下文用量」+ 右上角百分比；
  - 主进度条：`3,420 / 6,000 token`，副文案「还能再放约 2,580 token」；
  - 次行：「观察笔记 0 / 40,000」；
  - 状态行：「尚未压缩」或「上次压缩 3 分钟前 · 第 2 代」；
  - 按钮「立即压缩上下文」：`pendingTokens === 0` 或 `isCompacting` 时禁用；点击后 loading，成功刷新数据并短暂显示「已压缩」，失败显示错误文案；
  - 无可用消息时按钮下方提示「暂无可压缩内容」。

数据刷新（不轮询）：挂载与 `threadId` 变化时拉取；`useAuiState(s => s.thread.isRunning)` 由 true→false 时拉取；弹层打开时拉取；压缩成功后拉取。

`thread.aui.tsx`：`ThreadComponents` 增加 `ComposerContextUsage?: ComponentType`，在 `ComposerAction` 右侧按钮组（语音按钮之前）渲染。

`assistant.tsx`：`useMemo` 包一个闭包组件，把 `resourceId` / `threadId` 注入 `ComposerContextUsage` 后传给 `<Thread components={...} />`。

## 风险

- 压缩是一次 deepseek 调用，可能耗时数秒；用按钮 loading + `isCompacting` 双重呈现。
- 6000 是本地 tokenx 估算口径，provider 实际计数偏高；只影响展示精度，不影响压缩正确性。
- 开启 OM 后 `memory.test.ts` 中 `observationalMemory: false` 的断言需要同步更新。

## 验证

- agent：`memory.test.ts` 断言 OM 配置（6000 / bufferTokens false）；新增 `context-routes.test.ts` 覆盖 usage、compact、400、404、503；`index.test.ts` 增加两条路由路径。
- web：`api.test.ts` 断言两个请求的 URL/方法；新增 `context-usage.test.tsx` 覆盖环形百分比、打开弹层、点击压缩、禁用态与错误态；`assistant.test.tsx` 不回归。
- 手动：`pnpm dev` 后连续发多轮长消息，观察环形增长；点击「立即压缩上下文」后 `messageTokens` 下降、观察笔记增长。
- `pnpm test`、`pnpm typecheck`、`pnpm --filter web lint` 通过。
