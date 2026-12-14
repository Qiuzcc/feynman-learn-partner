# 输入框模型选择器（方案 A 单列浮层）设计文档

日期：2026-12-14
状态：已批准（2026-12-14）
原型：`docs/superpowers/prototypes/2026-12-14-model-selector-prototypes.html`（方案 A 区块，含无模型 / 1 个模型 / 24 个模型三种极端情况）

## 意图和原因

会话的模型、思考强度、上下文窗口目前只能在设置页配置，并且只对**新建会话**生效：创建会话时把全局默认快照进 `thread.metadata.runtimeConfig`（`apps/agent/src/server/conversation-service.ts:137-145`），之后没有任何写入接口。结果是已有会话想换模型、加深思考或放大上下文，只能去设置页改全局默认再新建会话。

本次在输入框左下角加一个模型选择器：平时只显示模型名称，点击弹出单列浮层，设置**当前会话**的模型、思考强度、上下文窗口，即选即生效。

## 目标

1. 输入框左下角（附件按钮右侧）显示当前会话的模型名称，点击弹出浮层。
2. 浮层内可设置当前会话的模型、思考强度、上下文窗口，任一项变更立即生效，无保存按钮。
3. 变更只影响当前会话：不改全局默认，不影响其它会话。
4. 切换模型时，思考强度与上下文窗口按该模型能力自动联动；不支持的整段隐藏。
5. 无模型、只有 1 个模型、模型很多三种极端情况都有明确形态。
6. 新会话输入框的上下文用量面板显示**真实阈值**（草稿选择 ?? 全局默认 ?? 128K），不再固定为 0。

## 非目标

- 不改设置页「会话配置」的语义（仍是新建会话的默认值）。
- 不做方案 B（主从双栏）、C（内联展开）、D（摘要＋滑块）。
- 不展示上下文用量、分项 token 或压缩入口（`ContextUsageIndicator` 的结构与交互保持现状，本次只修阈值来源）。
- 不改 `useContextUsage` 的取值规则（仍只读官方 usage 的最新一步）、不改压缩逻辑与 80% 安全阈值。
- 不做模型连通性测试、按供应商分组、「最近使用」排序。
- 不给历史消息补模型标注，不重写已生成内容。
- 不做「恢复会话默认」按钮。

## 反目标

- 切换模型导致重建 runtime、打断正在生成的回复，或让当前回复中途换模型。
- 改动全局默认，意外改变其它会话或之后新建的会话。
- 面板在窄窗口下越界，或与 slash 命令弹层互相遮挡。
- 用户改了当前会话的模型，却以为改的是全局默认。
- 因模型列表加载中或模型被删，误禁用已有会话的发送。
- 新会话的用量面板继续显示 `0 / 0` 这类假阈值，或为了显示阈值而用本地估算冒充用量。

## 约束

- 样式只用主题 token（`primary` / `primary-soft` / `muted-foreground` / `popover` 等），禁止写死颜色；字号按语义层级（触发器与行 `text-meta`，说明与辅助 `text-caption`）。
- 浮层复用 `@base-ui/react/popover`（与 `context-usage.aui.tsx:83-150` 同构），不自己实现定位、Esc 与外部点击。
- 不改 `thread.aui.tsx` 的槽位机制：左下角用现成的 `ComposerExtra` 插槽（`:129-142`、`:596-603`）。
- 不改 `ConversationDTO.contextUsageLimit` 的现有语义（仍是带 128K 兜底的数值）；`ContextUsageIndicator` 只改阈值来源，结构、交互与压缩逻辑不动。
- 联动规则（切换模型 → 重算强度/窗口）必须与设置页同源，抽成共享函数，避免两处漂移。
- 服务端校验规则要比「保存默认值」更严格（默认值保存不校验强度归属与档位上限，见 `apps/agent/src/server/settings-service.ts:255-280`）。
- 模型选项的失败反馈必须是**选择器局部**的，不写 provider 的全局 `error`（它会渲染成页面级横幅，`chat-page.tsx:200-207`）。
- 列表限高、搜索阈值等数值以实现为准，不做像素级断言。

## 方案

### 界面形态（用户已选）

四套方案在原型中对比过：

- **A 单列浮层（用户选定）**：模型列表在上，思考强度与上下文窗口各一组三段式控件。面板最窄（320px），三项参数一眼看完，窄窗口最稳。
- B 主从双栏：左栏选模型、右栏展示能力与用量条。模型多时解释力强，但面板更宽，且用量条与现有用量组件重复。
- C 内联展开：不弹浮层，在输入框上方展开设置条。零遮挡，但会顶起消息区，窄窗口换行占高。
- D 摘要＋滑块：触发器显示「模型 · 强度 · 窗口」，参数用滑块。参数一眼可见，但触发器更长、滑块精确点击与可访问性不如三段式。

选 A 的原因：三项参数固定、模型数量通常不大，最小面板即可覆盖；触发器只显示模型名称，保持输入框安静。

### 会话级配置落在哪里（我的决定）

- **写 `thread.metadata.runtimeConfig`（采用）**：新增写入接口整体重写快照。`/chat`（`chat-route.ts:106-125`）与 `/context/compact`（`context-routes.ts:75-96`）都每请求重读 metadata，改完下一条消息即生效，无需改发送链路。`/suggestions/welcome` 目前前端不传 `threadId`（`conversations-provider.tsx:139`），走全局默认，不受影响。
- 备选 1：只在前端记住选择，发送时随 `/chat` 请求传参。不改 metadata，但刷新即丢失，`/context/compact` 读不到同一份配置，容易出现「聊天用新模型、压缩用旧上限」的分裂。
- 备选 2：在设置库新增会话覆盖表。能力更强（可存多套预设），但引入新表与同步成本，而 metadata 快照机制已经存在且被多个入口共用。

### 草稿态的选择（我的决定）

草稿在首条消息发送时才创建会话（`conversation-runtime-slot.tsx:57-70` 的 `beforeSend` → `conversations-provider.tsx:283-335`），所以草稿选择**只存在前端内存**，创建会话时随 `POST /conversations` 一起落盘。创建先于首条消息发送，无竞态。代价是刷新页面后草稿选择回到全局默认。

### 草稿的上下文用量阈值（我的决定）

新会话目前显示 `0 / 0`，因为阈值被 `messageId` 门控成 0，而草稿又取不到会话记录。本次顺带接入真实阈值：

- 解析顺序：草稿显式选择 `draftModelConfig.contextUsageLimit` → 全局默认 `conversationDefaults.contextUsageLimit` → `DEFAULT_CONTEXT_USAGE_LIMIT`（128K，与 `chat-route` 和 DTO 兜底一致）。
- 已有会话仍用 DTO 的 `contextUsageLimit`（服务端已兜底），不改。
- 去掉 `messageId` 门控：`const limit = contextUsageLimit ?? DEFAULT_CONTEXT_USAGE_LIMIT`。`disabled` 仍要求 `messageId` 且 `used > 0`，所以无 usage 时百分比仍为 0、压缩按钮仍禁用，只是阈值与「剩余」显示真实值。
- 阈值与选择器同源：草稿态在浮层改窗口档位后，用量面板阈值即时同步；已有会话在服务端确认后同步。
- 不引入估算：用量仍只读官方 usage，阈值只是配置值。

### 变更如何生效（我的决定）

- 每次变更写**完整三元组**（模型 + 强度 + 窗口），不做字段级局部更新：切换模型时前端已按规则重算，一次请求即可落盘。
- 乐观值只保存在选择器本地，不写进 `conversations`；服务端确认后由 provider 用返回的 DTO 替换，失败则选择器回滚到 props 值并显示局部错误。
- 生成中允许切换：当前回复按请求开始时的快照跑完，下一条消息生效。

## 用户已决定的实现方式

- 方案 A 单列浮层；触发器只显示模型名称，不显示强度/窗口摘要。
- 即选即生效，无保存按钮。
- 浮层内不展示上下文用量条。
- 极端情况形态按原型：无模型给空状态并禁用发送；只有 1 个模型时列表改为静态一行；模型很多时列表限高滚动并出现搜索框。

## 现状（实现者必读）

- 会话模型配置是 thread metadata 快照：`ConversationRuntimeConfig`（`apps/agent/src/server/settings-types.ts:3-13`），创建时写入（`conversation-service.ts:137-145`），历史会话由迁移脚本回填（`apps/agent/src/server/settings-migration.ts:39-61`）。
- **没有写入接口**：`PATCH /conversations/:threadId` 只支持改标题（`conversation-routes.ts:138-150`）；`POST /conversations` 只接收 `{ resourceId }`（`:19`）。
- 发送时每请求读 metadata 并解析模型（`apps/agent/src/mastra/chat-route.ts:106-125`、`:143-166`）；模型与参数映射在 `model-registry.ts:50-119`（standard→medium、deep→high、off 与 custom 不传；上限 × 0.8 作为观察记忆阈值）。
- `ConversationDTO` 只暴露 `contextUsageLimit`（带 128K 兜底），没有 `modelEntryId` / `reasoningLevel`（`packages/contracts/src/conversations.ts:14-22`、`conversation-service.ts:79-112`）。
- 前端会话列表只在初始化拉一次（`conversations-provider.tsx:337-345`），单条更新走 `setConversations(map)`（如 `rename`，`:582-601`）。
- 档位与联动规则已有前端实现：`CONTEXT_LIMIT_TIERS = [200K, 400K, 1M]`、`getAvailableContextLimits`（`apps/web/src/features/settings/model-options.ts:1-10`），联动见 `conversation-settings.tsx:76-105`。
- 无全局默认模型时创建会话会 409（`ConversationConfigurationError`，`conversation-service.ts:52-59`）；`model_entries` 有记录但 `default_model_id` 为空是可达状态（只有「会话配置」页写默认值）。
- `Assistant` 目前把禁用原因写死为 `canStartRun ? undefined : RUN_LIMIT_MESSAGE`（`assistant.tsx:105-111`），叠加模型相关原因需要改这里。
- 新会话的用量阈值目前是固定的 0：`ContextUsageIndicator` 用 `const limit = messageId ? (contextUsageLimit ?? DEFAULT_CONTEXT_USAGE_LIMIT) : 0`（`context-usage.aui.tsx:58-60`），没有助手消息时阈值为 0，面板显示 `0 / 0` 并隐藏「剩余」（`context-breakdown.aui.tsx:45-50`）。
- 草稿取不到阈值：草稿不在会话列表里，`conversation-runtime-slot.tsx:46-48` 得到 `undefined`（现有用例 `conversation-runtime-slot.test.tsx:172-185` 断言草稿传 `undefined`）。
- 该行为是 2026-12-13 规格的明确决定（「新会话尚未创建线程、没有 usage metadata 时，展示阈值 0，不猜测配置」，`docs/superpowers/specs/2026-12-13-metadata-context-breakdown-design.md`）。**本次取代这一条**：阈值改用真实配置值，用量本身仍只用官方 usage。

## 数据契约

### 1. `ConversationDTO` 新增原始配置字段

```ts
// packages/contracts/src/conversations.ts
export type ConversationModelConfig = {
  modelEntryId: string
  reasoningLevel: ReasoningLevel | null
  contextUsageLimit: number | null
}

export type ConversationDTO = {
  // …现有字段不变
  contextUsageLimit: number // 保持现状：用量组件用，带 128K 兜底
  modelConfig: ConversationModelConfig | null // 新增：选择器回显用原始值；无 runtimeConfig 的旧会话为 null
}
```

`toDTO` 从 `thread.metadata.runtimeConfig` 原样取值，不兜底、不改写。

### 2. 创建会话支持初始配置

```ts
POST /conversations
{ resourceId: string, modelConfig?: { modelEntryId, reasoningLevel?, contextUsageLimit } }
→ 201 { conversation: ConversationDTO }
```

不传 `modelConfig` 时行为不变。

### 3. 更新会话配置

```ts
PUT /conversations/:threadId/model-config
{ resourceId, modelEntryId, reasoningLevel?, contextUsageLimit: number | null }
→ 200 { conversation: ConversationDTO }
```

- 整体重写 `thread.metadata.runtimeConfig`，其余 metadata 原样合并（沿用 `rename` 的 `...thread.metadata` 写法，`conversation-service.ts:195-204`；底层 `updateThread` 写时重读并合并 metadata，不会丢字段）。
- 不用 `PATCH /conversations/:threadId`：该路径已被改标题占用，同 method + path 无法注册两条。

### 4. 服务端校验

| 规则 | 失败响应 |
| --- | --- |
| `modelEntryId` 必须存在于 `model_entries` | 400 `Model not found` |
| `reasoningLevel` 若提供，必须在该模型 `reasoningLevels` 内；custom / 空列表必须省略 | 400 `Invalid reasoning level` |
| `contextUsageLimit` 必须为 `null` 或 `getAvailableContextLimits(contextWindow)` 之一 | 400 `Unsupported context usage limit` |
| 会话不属于该 `resourceId` | 404（沿用 `ownedThread`） |

不校验 `status === 'connected'`：与默认值保存保持一致，避免模型状态变化后用户连强度/窗口都改不了；「只列已连接模型」由前端负责。

### 5. 运行配置构造

`ConversationSettingsProvider`（`conversation-service.ts:48-50`）新增：

```ts
buildRuntimeConfig(input: {
  modelEntryId: string
  reasoningLevel?: ReasoningLevel
  contextUsageLimit: number | null
}): Promise<ConversationRuntimeConfig>
```

由 `SettingsRepository` 实现（紧邻 `getConversationRuntimeConfig`，`settings-repository.ts:362-391`）：**按 `modelEntryId` 查 `model_entries`，不读 `app_settings`**；`reasoningLevels` 为空时省略 `reasoningLevel` 字段；`SettingsService` 透传（`:282-287`）。

## 交互设计

### 触发器

- 位置：输入框左下角，附件按钮右侧（`ComposerExtra` 插槽）。
- 形态：模型名称 + 下拉箭头，`text-meta`、`text-muted-foreground`，hover 提亮，展开时 `bg-primary-soft text-primary`。
- 状态：

| 状态 | 显示 |
| --- | --- |
| 会话模型在已连接列表中 | `displayName ?? modelId` |
| 草稿：有显式选择 | 所选模型 |
| 草稿：无显式选择、有全局默认 | 全局默认模型 |
| 会话 `modelEntryId` 不在已连接列表（被删/未连接） | 「选择模型」 |
| 草稿：无显式选择、无全局默认 | 「选择模型」 |
| 无已连接模型 | 「未配置模型」 |
| 模型选项加载中且无法解析名称 | 「加载中…」，浮层内显示加载态、不渲染列表 |

### 浮层

- 容器：`side="top" align="start" sideOffset={8}`，宽 320px，Portal 渲染（避开 slash 弹层的 `absolute z-30`）。
- 结构（自上而下，段间分隔线）：
  1. **模型**：`role="radiogroup"`，每行 `role="radio"` + `aria-checked`，右侧显示「供应商 · 窗口」，选中行加粗并显示勾选图标。
  2. **思考强度**：三段式（关闭 / 标准 / 深度），`role="radiogroup"`。
  3. **上下文窗口**：三段式（200K / 400K / 1M），超出模型窗口的档位置灰禁用。
  4. **底部说明**：`仅对当前会话生效`；模型不支持某项时追加 `该模型不支持思考强度与上下文窗口设置`。
- 不支持的整段隐藏：无 `reasoningLevels` 的模型不渲染思考强度段；`contextWindow` 为空或不足 200K 的模型不渲染上下文窗口段。
- 关闭：点击外部、Esc、再次点击触发器（Popover 默认）。

### 联动与回显校正（与设置页共享）

切换模型时一次性重算：

- `reasoningLevel`：支持 `standard` 取 `standard`，否则取 `reasoningLevels[0]`；不支持则省略。
- `contextUsageLimit`：可用档位含 200K 取 200K，否则 `null`。

**打开浮层时也按当前模型能力校正显示值**（与原型 `normalize` 一致）：快照里的强度若已不在模型支持列表（模型被编辑过），显示为规则默认值；窗口档位同理。校正只影响显示，**不静默写服务端**；用户点击任一项时写完整三元组（含已校正的值），因此点击「已高亮项」也会把校正值落盘。

### 极端情况

| 情况 | 形态 |
| --- | --- |
| 无已连接模型 | 触发器「未配置模型」；浮层只有空状态：标题「暂无已连接的模型」+ 说明 + 「前往模型管理」（跳 `/settings/models`） |
| 只有 1 个已连接模型 | 若它就是当前会话模型：不渲染可选列表，改为静态一行（名称 + 供应商·窗口 + 勾选图标）；否则仍渲染为可选单行，让用户能改选 |
| 模型很多 | 超过 8 个时列表限高滚动（原型 196px）并出现搜索框（按名称/供应商过滤，输入时不丢焦点）；无匹配显示「未找到匹配的模型」；不分组 |

### 发送前置校验

只对**草稿**（会话尚未创建）生效；已有会话不因模型列表状态禁用发送，保持现状（快照仍可用，失败由现有错误链路呈现）。

草稿的 `canSend` 条件：`canStartRun` && 模型选项已就绪 && 已连接模型数 > 0 &&（草稿有显式选择 || 存在全局默认）。

原因优先级：`未配置模型，无法发送`（无已连接模型）> `请先选择模型`（无默认且未选择）> `RUN_LIMIT_MESSAGE`（运行数超限）。模型选项加载中**不禁用**发送。

`Assistant` 改动：新增 `modelBlockReason?: string`；`canSend = canStartRun && !modelBlockReason`；`sendDisabledReason = modelBlockReason ?? (canStartRun ? undefined : RUN_LIMIT_MESSAGE)`。

### 上下文用量面板

- 新会话（草稿）：面板显示 `0 / <真实阈值>` 与「剩余 <阈值>」，百分比 0%，压缩按钮禁用（无 usage 可整理）。
- 阈值随选择器联动：草稿态改窗口档位后即时变化；已有会话在服务端确认后变化。
- 模型选项加载中：先显示 128K 兜底，不回退到 0。

### 反馈与并发

- 选择器持有本地乐观值（不写 `conversations`）：点击后立即高亮新值 → 发请求 → 成功时 provider 用服务端 DTO 替换（此时用量组件的上限才更新）→ 失败时选择器回滚到 props 值，并在浮层内显示错误（`text-caption text-destructive`）。
- provider 方法签名：`updateModelConfig(threadId, input): Promise<{ ok: true } | { ok: false; message: string }>`。成功 `setConversations(map)` 替换该会话；失败**不改状态、不调用 `setError`**（避免页面级粘性横幅）。
- 连续快速切换按请求序号丢弃过期响应（沿用 `titleRevisionRef` 模式，`conversations-provider.tsx:586-590`）；props 变化时选择器重置本地值（沿用 `context-usage.aui.tsx:52-57` 的渲染期守卫写法）。

### 模型选项数据

- hook（建议 `apps/web/src/features/settings/use-model-options.ts`）：`getSettings()` + 模块级缓存与 in-flight 去重，返回 `{ models（已连接）, defaults, status }`。
- 导出 `invalidate()`；设置页写操作（`createModels` / `updateModel` / `deleteModel` / `saveConversationDefaults`）成功后调用；浮层每次打开时若已标记失效则重取，保证设置页新增/连接的模型立刻可选。

### 可访问性

- 触发器 `aria-haspopup="dialog"`、`aria-expanded`；浮层 `role="dialog"` + `aria-label="会话模型设置"`。
- 三组单选语义用 `radiogroup` / `radio` + `aria-checked`（原型里的 `aria-pressed` / `aria-selected` 不适用于按钮）。
- 搜索框 `aria-label="搜索模型"`；图标 `aria-hidden`。

## 状态与边界

- **草稿选择只在内存**：刷新后回到全局默认；新建草稿时重置；首条消息创建会话后清空。
- **旧会话无 `runtimeConfig`**：`modelConfig` 为 `null`，面板按全局默认回显；用户一旦选择即写入完整快照（顺带修复这类会话）。
- **模型被改/被删**：更新时按当前 `model_entries` 整体重写快照（`baseUrl` / `modelId` / `connectionId` 一并刷新）；apiKey 仍按 `connectionId` 实时读取，轮换密钥无需改动。模型从已连接列表消失时不禁用发送，触发器提示「选择模型」。
- **切换不重建 runtime**：模型每请求解析，agent/memory 是进程级单例（`apps/agent/src/mastra/index.ts:54-63`）。
- **草稿阈值**：`conversationDefaults.contextUsageLimit` 为 `null`（用户显式清空）时按 128K 显示，与 `chat-route` 的兜底一致；模型选项加载中同样先显示 128K。

## 实现落点

**contracts / agent**

- `packages/contracts/src/conversations.ts`：新增 `ConversationModelConfig`，`ConversationDTO` 加 `modelConfig`。
- `apps/agent/src/server/settings-repository.ts`：新增 `buildRuntimeConfig`。
- `apps/agent/src/server/settings-service.ts`：透传 `buildRuntimeConfig`。
- `apps/agent/src/server/conversation-service.ts`：provider 接口加方法；`create` 支持可选 `modelConfig`；新增 `updateModelConfig`（`ownedThread` → 构造 → `updateThread` 合并 metadata → `toDTO`）；`toDTO` 输出 `modelConfig`。
- `apps/agent/src/server/conversation-routes.ts`：`createBodySchema` 加可选 `modelConfig`；新增 `PUT /conversations/:threadId/model-config` 与 zod schema。

**web**

- `apps/web/src/features/chat/api.ts`：`createConversation(resourceId, modelConfig?)`；新增 `updateConversationModelConfig(resourceId, threadId, input)`。
- `apps/web/src/features/chat/conversations-provider.tsx`：新增 `draftModelConfig` state（`openDraft` 新建分支与 `ensureDraftThread` 成功后重置）；`ensureDraftThread` 传 `draftModelConfig`；新增 context 方法 `updateModelConfig`（返回结果对象，成功替换 DTO，失败不改状态不置 `error`）；草稿选择走 `setDraftModelConfig`（不发请求）。
- `apps/web/src/features/chat/conversation-runtime-slot.tsx`：取 `conversation?.modelConfig` 与 `draftModelConfig` 传给 `Assistant`；按「发送前置校验」计算 `modelBlockReason`；草稿的 `contextUsageLimit` 按「草稿的上下文用量阈值」解析后传给 `Assistant`（已有会话仍传 DTO 值）。
- `apps/web/src/features/chat/assistant-ui/elements/context-usage.aui.tsx`：去掉 `messageId` 门控，阈值改为 `contextUsageLimit ?? DEFAULT_CONTEXT_USAGE_LIMIT`；`disabled` 条件不变。
- `apps/web/src/features/chat/assistant.tsx`：`AssistantProps` 加 `modelConfig` / `onModelConfigChange` / `modelBlockReason`；`components` memo 增加 `ComposerExtra: () => <ModelSelector … />`；`canSend` 与 `sendDisabledReason` 按上文组合。
- 新增 `apps/web/src/features/chat/assistant-ui/elements/model-selector.aui.tsx`：触发器 + 浮层 + 极端情况 + 本地乐观值与错误。
- 新增 `apps/web/src/features/settings/use-model-options.ts`（含 `invalidate()`）；设置页各写操作成功后调用 `invalidate()`。
- `apps/web/src/features/settings/model-options.ts`：抽出「切换模型 → 重算强度/窗口」共享函数，`conversation-settings.tsx` 改为复用。

## 验证要求

断言行为与契约，不锁定文案、尺寸、颜色或 className。

**agent**

1. `settings-repository.test.ts`：`buildRuntimeConfig` 正常构造；custom / 空 `reasoningLevels` 省略 `reasoningLevel`；模型不存在抛错；档位与强度校验。
2. `conversation-service.test.ts`：`updateModelConfig` 写入并保留其它 metadata（`titleSource` 等）；越权 404；校验失败 400；`create` 带 `modelConfig` 时快照为传入值，不带时仍为全局默认。
3. `conversation-routes.test.ts`：`PUT /conversations/:threadId/model-config` 200 / 400 / 404；`POST /conversations` 带 `modelConfig` 返回 201 且 metadata 正确；DTO 含 `modelConfig`。
4. 回归：`chat-route`、`context-routes` 现有用例不变。

**web**

1. `model-selector` 组件测试：触发器显示当前模型（含「选择模型」「未配置模型」「加载中」状态）；点击展开；三组单选可切换并调用更新回调；切换模型按共享规则重算三元组；回显按能力校正；不支持的段不渲染；超出窗口的档位禁用；超过 8 个模型出现搜索并可过滤、无匹配提示；单模型在「就是当前模型」时为静态行、否则可选；无模型渲染空状态并可跳转；请求失败回滚并显示局部错误。
2. `conversations-provider` 测试：草稿选择传给 `createConversation`；更新成功后列表中该会话 `modelConfig` 更新；失败返回 `{ ok: false }`、不改 `conversations`、不置全局 `error`。
3. `conversation-runtime-slot` 测试：`modelConfig` 透传给 `Assistant`；草稿在「无已连接模型」「无默认且未选择」时给出对应 `modelBlockReason`；已有会话不因模型列表状态被禁用；加载中不禁用。
4. 草稿阈值：`conversation-runtime-slot` 测试更新现有「草稿传 `undefined`」用例（`conversation-runtime-slot.test.tsx:172-185`）为「草稿传解析后的阈值」，并覆盖「草稿显式选择优先于全局默认」「已有会话仍传 DTO 值」「默认值为 `null` 时传 128K」；`context-usage.test.tsx` 补充「无 usage 时阈值不再是 0、百分比仍为 0、压缩按钮仍禁用」。
5. `use-model-options` 测试：并发调用只发一次请求；`invalidate()` 后重取。

**浏览器验证**

原型方案 A 的常规与三种极端情况；明暗主题；860 窄窗口下面板不越界；生成中切换不影响当前回复、下一条消息生效；失败回滚且不出现页面级错误横幅；草稿刷新后回到全局默认；在设置页新增模型后回到对话页，浮层能看到新模型；新会话输入框点开用量面板显示真实阈值与剩余，在浮层改窗口档位后阈值同步，发首条消息后与 DTO 一致。

## 留给构建者的内容

- 列表限高与搜索阈值的最终数值（原型为 196px / 8 个）。
- 模型选项 hook 放 `features/settings` 还是 `features/chat`，以依赖方向更干净为准。
- 错误提示与空状态文案措辞（保持中文、简短）。
- 加载态的具体呈现（文案或骨架）。
- 是否给「生成中切换」加一行「下一条消息生效」的弱提示。
