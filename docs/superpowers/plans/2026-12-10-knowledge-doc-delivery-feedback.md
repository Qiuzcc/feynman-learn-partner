# 知识文档工作流：对话区交付反馈 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让知识文档工作流在对话区以"斜杠命令消息 + 六步时间线交付卡片"的形式出现在触发位置，并随流程实时更新阶段、可直接推进；已交付卡片作为只读历史保留。

**Architecture:** 后端在 run 上记录 `anchorMessageId`，并把 Mastra 工作流的步骤状态推导为 `steps` / `stats` 放进 run DTO；前端把 run 状态上提到 workspace 级 `KnowledgeDocProvider`，通过 `ThreadComponents.ExchangeTail` 插槽在锚点消息后渲染虚拟消息（命令气泡 + 卡片），面板退化为受控编辑器。卡片不写入聊天消息库或 memory。

**Tech Stack:** Mastra 1.87（workflow state reader）、zod 4、Next 16 / React 19、assistant-ui 0.15、@tanstack/react-virtual、vitest + jsdom。

**Spec:** `docs/superpowers/specs/2026-12-10-knowledge-doc-delivery-feedback-design.md`

## Global Constraints

- 卡片与命令气泡不写入聊天 runtime / message store / Mastra memory；只由 run 数据驱动。
- 轮询间隔 1500ms；run 持续 `running` 超过 120000ms 标记 stale；不引入 SSE。
- 交付预览容器最大高度 96px，超出截断并可展开/收起。
- 已交付卡片只读：仅"打开面板""复制路径"；"再次生成"只在面板。
- 六步 id 固定：`extract-history, generate-outline, review-outline, generate-document, review-document, save-document`；状态固定：`pending | running | waiting_user | done | failed`。
- 文案使用设计文档中的中文原文；数字用 `toLocaleString('zh-CN')`。
- 每个 task 完成后单独 commit（项目规则）。
- 两 app 的 `test`、`typecheck` 通过，`apps/web` 的 `lint` 通过才算完成。

## Review Focus

- **旧 run 缺 `anchorMessageId` / `messageCount`**：升级前创建的 run 在 `list`/`get` 中不得报错、不得渲染卡片、不得显示 NaN；期望它们仍能在面板打开。→ Task 2、Task 3 的 null 用例。
- **锚点消息落在分页窗口之外**：消息未加载时不得渲染卡片，也不得把它塞到列表末尾造成错位。→ Task 7 的未命中用例。
- **面板有未保存编辑时从卡片确认**：必须使用共享编辑内容，不得把旧 `run.outline` 提交上去。→ Task 4、Task 6 的编辑内容用例。
- **同一锚点连续触发两次**：两张卡片按时间正序堆叠，较早的一张只读，不得互相覆盖。→ Task 7 的堆叠用例。
- **切换会话时旧轮询回包**：旧线程的响应不得写入新线程状态，否则卡片阶段串台。→ Task 3 的切换用例。

---

### Task 1: 工作流补 `messageCount` 与 `anchorMessageId`

**Files:**
- Modify: `apps/agent/src/mastra/workflows/knowledge-doc-transcript.ts`
- Modify: `apps/agent/src/mastra/workflows/knowledge-doc.ts`
- Test: `apps/agent/src/mastra/workflows/knowledge-doc-transcript.test.ts`
- Test: `apps/agent/src/mastra/workflows/knowledge-doc.test.ts`

**Interfaces:**
- Produces: `buildTranscript(messages: UIMessage[]): { transcript: string; sources: DocSource[]; messageCount: number }`（`messageCount` = 至少贡献了一段文本或引用内容的消息数）
- Produces: workflow `inputSchema` 为 `{ resourceId: string; threadId: string; anchorMessageId?: string }`
- Produces: `extract-history` 输出为 `{ threadTitle: string; transcript: string; sources: DocSource[]; messageCount?: number }`（可选字段，兼容升级前挂起的 run）

- [ ] **Step 1: 写失败测试（transcript）**

在 `knowledge-doc-transcript.test.ts` 增加，并把既有 `expect(buildTranscript([])).toEqual({ transcript: '', sources: [] })` 改为包含 `messageCount: 0`：

```ts
it('counts messages that contribute content', () => {
  const result = buildTranscript([
    {
      id: 'u1',
      role: 'user',
      parts: [{ type: 'text', text: '问题' }],
    },
    {
      id: 'a1',
      role: 'assistant',
      parts: [{ type: 'text', text: '回答' }],
    },
    {
      id: 'a2',
      role: 'assistant',
      parts: [{ type: 'text', text: '   ' }],
    },
  ] as UIMessage[])

  expect(result.messageCount).toBe(2)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter agent exec vitest run src/mastra/workflows/knowledge-doc-transcript.test.ts`
Expected: FAIL（`messageCount` 不是 number / 对象结构不符）

- [ ] **Step 3: 实现**

`buildTranscript` 内新增计数器，在 `if (lines.length > 0) blocks.push(...)` 处同自增并返回 `messageCount`。`knowledge-doc.ts` 中：

```ts
const extractedSchema = z.object({
  threadTitle: z.string(),
  transcript: z.string(),
  sources: z.array(sourceSchema),
  messageCount: z.number().optional(),
})
```

extract 步返回中带上 `messageCount`；workflow `inputSchema` 增加 `anchorMessageId: z.string().optional()`。

- [ ] **Step 4: 写失败测试（workflow 透传）**

在 `knowledge-doc.test.ts` 增加：

```ts
it('accepts an anchor message id and reports message count', async () => {
  const { workflow } = setup()
  const run = await workflow.createRun()
  await run.start({
    inputData: { ...INPUT, anchorMessageId: 'm2' },
  })

  const state = await workflow.getWorkflowRunById(run.runId)
  expect(state?.payload?.anchorMessageId).toBe('m2')
  const extracted = createWorkflowStateReader(state!).getStepOutput<{
    messageCount: number
  }>('extract-history')
  expect(extracted?.messageCount).toBe(2)
})
```

（`createWorkflowStateReader` 从 `@mastra/core/workflows` 引入。）

- [ ] **Step 5: 运行测试并确认通过**

Run: `pnpm --filter agent exec vitest run src/mastra/workflows/knowledge-doc-transcript.test.ts src/mastra/workflows/knowledge-doc.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add apps/agent/src/mastra/workflows
git commit -m "feat(agent): add message count and anchor id to knowledge doc workflow"
```

---

### Task 2: Service 输出 `steps` / `stats` / `anchorMessageId`

**Files:**
- Modify: `apps/agent/src/server/knowledge-doc-service.ts`
- Test: `apps/agent/src/server/knowledge-doc-service.test.ts`

**Interfaces:**
- Consumes: Task 1 的 payload `anchorMessageId` 与 extract 输出 `messageCount`
- Produces:

```ts
export type KnowledgeDocStepStatus =
  | 'pending' | 'running' | 'waiting_user' | 'done' | 'failed'

export type KnowledgeDocStep = {
  id:
    | 'extract-history'
    | 'generate-outline'
    | 'review-outline'
    | 'generate-document'
    | 'review-document'
    | 'save-document'
  status: KnowledgeDocStepStatus
}

export type KnowledgeDocRun = {
  // 既有字段不变
  anchorMessageId: string | null
  steps: KnowledgeDocStep[]
  stats: { messageCount: number | null; sourceCount: number }
}
```

**推导弹定（实现按此写死）：**
- 真实步骤 `state.steps[stepId]`：缺失 → `pending`；`running`/`waiting` → `running`；`suspended` → `done`；`success` → `done`；`failed` → `failed`；其余（`skipped`/`canceled` 等）→ `pending`。
- `review-outline`：`generate-outline` 为 `suspended` → `waiting_user`；`success` → `done`；`failed` → `failed`；否则 `pending`。`review-document` 同理基于 `generate-document`。
- `save-document`：`success` → `done`；`failed` → `failed`；`running` 且 `generate-document` 已成功 → `running`；否则 `pending`。
- `stats.sourceCount` = extract 输出 `sources.length ?? 0`；`stats.messageCount` = extract 输出 `messageCount ?? null`。
- `anchorMessageId` = `state.payload?.anchorMessageId ?? null`。

- [ ] **Step 1: 写失败测试**

在 `knowledge-doc-service.test.ts` 增加（沿用 `releaseOutline` / `waitForRun`）：

```ts
it('captures the last message id as the anchor', async () => {
  const { service, releaseOutline } = setup()
  releaseOutline()
  const run = await startSuspendedOutline(service)

  expect(run.anchorMessageId).toBe('m1')
  expect(run.stats).toEqual({ messageCount: 1, sourceCount: 0 })
})

it('maps the six-step timeline across stages', async () => {
  const { service, releaseOutline } = setup()
  releaseOutline()
  const outlineRun = await startSuspendedOutline(service)
  expect(outlineRun.steps).toEqual([
    { id: 'extract-history', status: 'done' },
    { id: 'generate-outline', status: 'done' },
    { id: 'review-outline', status: 'waiting_user' },
    { id: 'generate-document', status: 'pending' },
    { id: 'review-document', status: 'pending' },
    { id: 'save-document', status: 'pending' },
  ])

  await service.resume(RESOURCE_ID, outlineRun.runId, {
    outline: '# 新标题\n## A',
  })
  const documentRun = await waitForRun(
    service,
    outlineRun.runId,
    item => item.status === 'suspended' && item.stage === 'document',
  )
  expect(documentRun.steps).toEqual([
    { id: 'extract-history', status: 'done' },
    { id: 'generate-outline', status: 'done' },
    { id: 'review-outline', status: 'done' },
    { id: 'generate-document', status: 'done' },
    { id: 'review-document', status: 'waiting_user' },
    { id: 'save-document', status: 'pending' },
  ])
})

it('marks the failing step and leaves later steps pending', async () => {
  const { service, memory } = setup()
  memory.messages = []
  const { runId } = await service.start(RESOURCE_ID, THREAD_ID)
  const run = await waitForRun(service, runId, item => item.status === 'failed')

  expect(run.steps.map(step => step.status)).toEqual([
    'failed',
    'pending',
    'pending',
    'pending',
    'pending',
    'pending',
  ])
})
```

（失败步骤是 `extract-history`，因为空会话在那里抛错。）

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter agent exec vitest run src/server/knowledge-doc-service.test.ts`
Expected: FAIL（`anchorMessageId` / `steps` undefined）

- [ ] **Step 3: 实现**

- `start()`：`ownedThread` 后 `const { messages } = await memory.recall({ threadId, perPage: false, orderBy: { field: 'createdAt', direction: 'ASC' } })`，取排序后最后一条的 `id`（无消息为 `null`），传入 `startAsync({ inputData: { resourceId, threadId, anchorMessageId } })`。
- 新增私有 `buildSteps(state: WorkflowState): KnowledgeDocStep[]`，按上面的推导演定实现，并在 `toRun()` 返回中带上 `anchorMessageId`、`steps`、`stats`。
- `stats` 通过 `reader.getStepOutput('extract-history')` 读取。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm --filter agent exec vitest run src/server/knowledge-doc-service.test.ts`
Expected: PASS（含既有用例）

- [ ] **Step 5: Commit**

```bash
git add apps/agent/src/server
git commit -m "feat(agent): expose anchor id and six-step timeline on knowledge doc runs"
```

---

### Task 3: Web API 类型 + hook 返回全部 runs 与 reload

**Files:**
- Modify: `apps/web/lib/knowledge-doc-api.ts`
- Modify: `apps/web/components/chat/use-knowledge-doc-run.ts`
- Test: `apps/web/components/chat/use-knowledge-doc-run.test.ts`

**Interfaces:**
- Produces: `KnowledgeDocRun` 增加 `anchorMessageId: string | null`、`steps: KnowledgeDocStep[]`、`stats: { messageCount: number | null; sourceCount: number }`；新增导出类型 `KnowledgeDocStepStatus`、`KnowledgeDocStep`。
- Produces: `useKnowledgeDocRun(...)` 返回值增加 `runs: KnowledgeDocRun[]`（最新在前）与 `reload: () => Promise<void>`；`run` 仍为 `runs[0] ?? null`。

- [ ] **Step 1: 写失败测试**

在 `use-knowledge-doc-run.test.ts` 的 `makeRun` 默认值中补：

```ts
anchorMessageId: 'm1',
steps: [],
stats: { messageCount: 1, sourceCount: 0 },
```

新增用例：

```ts
it('exposes all runs newest first and reloads the list', async () => {
  const newest = makeRun({ runId: 'run-2' })
  const older = makeRun({ runId: 'run-1' })
  apiMocks.listKnowledgeDocRuns.mockResolvedValue([newest, older])

  const { result } = renderUseRun()
  await flush()

  expect(result.current.runs.map(run => run.runId)).toEqual(['run-2', 'run-1'])
  expect(result.current.run?.runId).toBe('run-2')

  await act(() => result.current.reload())
  expect(apiMocks.listKnowledgeDocRuns).toHaveBeenCalledTimes(2)
})
```

新增用例：`runs` 为最新在前、`reload()` 重新请求；切换会话后旧轮询回包不写入新线程；fixture 中 `anchorMessageId: null`、`stats.messageCount: null` 的 run 可以正常载入（不崩、不产生 NaN）。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter web test -- use-knowledge-doc-run`
Expected: FAIL（`runs` / `reload` 不存在）

- [ ] **Step 3: 实现**

- `knowledge-doc-api.ts` 增加类型字段（服务端总是返回；测试 fixture 同步补齐）。
- hook 的 `RunState` 改为持有 `runs`；`list` 结果整体写入；`start()` 把新 run 插到最前（同 runId 去重）；`resume()` 用 `get` 结果替换同 runId；轮询结果替换 `runs[0]`；导出 `reload()` 重新 list。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm --filter web test -- use-knowledge-doc-run`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/knowledge-doc-api.ts apps/web/components/chat/use-knowledge-doc-run.ts apps/web/components/chat/use-knowledge-doc-run.test.ts
git commit -m "feat(web): expose all knowledge doc runs and reload from the run hook"
```

---

### Task 4: `KnowledgeDocProvider`（共享 run、编辑草稿、命令入口）

**Files:**
- Create: `apps/web/components/chat/knowledge-doc-context.tsx`
- Create: `apps/web/lib/knowledge-doc-steps.ts`
- Test: `apps/web/components/chat/knowledge-doc-context.test.tsx`
- Test: `apps/web/lib/knowledge-doc-steps.test.ts`

**Interfaces:**
- Produces（`lib/knowledge-doc-steps.ts`）：

```ts
export const STEP_LABELS: Record<KnowledgeDocStep['id'], string> // 提取会话/生成大纲/确认大纲/生成正文/确认正文/保存文档
export function stageKey(run: KnowledgeDocRun | null): string | null // `${runId}:${stage}`，仅 suspended
export function activeStepIndex(run: KnowledgeDocRun): number // 首个 running/waiting_user/failed，否则最后一个 done，否则 0
```

- Produces（context）：

```ts
export type KnowledgeDocContextValue = {
  runs: KnowledgeDocRun[]
  run: KnowledgeDocRun | null
  loading: boolean
  error: string | null
  stale: boolean
  editorDraft: { key: string; content: string } | null
  setEditorContent: (content: string) => void
  start: () => Promise<void>
  reload: () => Promise<void>
  confirm: () => Promise<void>
  saveDraft: (content: string) => Promise<void>
  startOrOpen: () => Promise<void>
  openPanel: () => void
}

export const KnowledgeDocContext: ReactContext<KnowledgeDocContextValue>
export function KnowledgeDocProvider(props: {
  resourceId: string
  threadId: string
  onOpenPanel: () => void
  children: ReactNode
}): JSX.Element
export function useKnowledgeDocContext(): KnowledgeDocContextValue // 缺少 Provider 时抛错
export function useOptionalKnowledgeDocContext(): KnowledgeDocContextValue | null
```

- `confirm()`：`run` 必须 `suspended`；内容取「`editorDraft` 命中当前 `stageKey` 的 content」否则 `stage === 'outline' ? run.outline : run.document`；先 `saveDraft(content)` 再 `resume({ [stage]: content })`。
- `startOrOpen()`：已加载的 `runs[0]` 为 `running`/`suspended` 时 `reload()`，否则 `start()`；两次路径都调用 `openPanel()`。为拿最新状态，先 `await reload()` 再判断也可以，但必须只发一次 list。
- `setEditorContent`：无 `stageKey` 时忽略；有则写 `{ key, content }`。

- [ ] **Step 1: 写失败测试（纯函数）**

`knowledge-doc-steps.test.ts`：suspended outline → `'run-1:outline'`；`running` → `null`；`activeStepIndex` 对 waiting/失败/全 done 的取值。

- [ ] **Step 2: 写失败测试（provider）**

`knowledge-doc-context.test.tsx`：`vi.mock('@/lib/knowledge-doc-api')`，用探针组件读取 context：

```tsx
it('confirms with the shared edited content', async () => {
  apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun()])
  apiMocks.resumeKnowledgeDocRun.mockResolvedValue({ runId: 'run-1' })
  apiMocks.saveKnowledgeDocDraft.mockResolvedValue(undefined)
  apiMocks.getKnowledgeDocRun.mockResolvedValue(makeRun())

  render(<KnowledgeDocProvider resourceId="resource-a" threadId="thread-a" onOpenPanel={() => {}}>
    <Probe />
  </KnowledgeDocProvider>)
  await flush()

  act(() => result.setEditorContent('# 编辑后大纲'))
  await act(() => result.confirm())

  expect(apiMocks.saveKnowledgeDocDraft).toHaveBeenCalledWith(
    'resource-a', 'run-1', '# 编辑后大纲',
  )
  expect(apiMocks.resumeKnowledgeDocRun).toHaveBeenCalledWith(
    'resource-a', 'run-1', { outline: '# 编辑后大纲' },
  )
})

it('starts a new run when the latest run is finished, and opens the panel', async () => {
  apiMocks.listKnowledgeDocRuns.mockResolvedValue([makeRun({ status: 'success', stage: 'saved' })])
  apiMocks.startKnowledgeDocRun.mockResolvedValue({ runId: 'run-new' })
  apiMocks.getKnowledgeDocRun.mockResolvedValue(makeRun({ runId: 'run-new', status: 'running', stage: 'outline', outline: null }))

  // startOrOpen() 后
  expect(apiMocks.startKnowledgeDocRun).toHaveBeenCalled()
  expect(onOpenPanel).toHaveBeenCalled()
})
```

- [ ] **Step 3: 运行确认失败**

Run: `pnpm --filter web test -- knowledge-doc-steps knowledge-doc-context`
Expected: FAIL（模块不存在）

- [ ] **Step 4: 实现**

- `knowledge-doc-steps.ts` 按接口实现三个纯函数。
- `knowledge-doc-context.tsx`：内部调用 `useKnowledgeDocRun`；`editorDraft` 用 `useState`，`stageKey` 变化时不主动清空（key 不匹配即自然失效）；`confirm` / `startOrOpen` 按接口实现；`useKnowledgeDocContext` 在缺少 Provider 时抛错。

- [ ] **Step 5: 运行确认通过**

Run: `pnpm --filter web test -- knowledge-doc-steps knowledge-doc-context`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add apps/web/components/chat/knowledge-doc-context.tsx apps/web/components/chat/knowledge-doc-context.test.tsx apps/web/lib/knowledge-doc-steps.ts apps/web/lib/knowledge-doc-steps.test.ts
git commit -m "feat(web): add knowledge doc run provider with shared draft and command entry"
```

---

### Task 5: 面板改为消费 context

**Files:**
- Modify: `apps/web/components/chat/knowledge-doc-panel.tsx`
- Test: `apps/web/components/chat/knowledge-doc-panel.test.tsx`

**Interfaces:**
- Consumes: `useKnowledgeDocContext()` 的 `run/loading/error/stale/editorDraft/setEditorContent/start/resume/saveDraft`
- Produces: `KnowledgeDocPanelProps = { onClose: () => void }`（`resourceId` / `threadId` 移除）

- [ ] **Step 1: 改测试为 fake provider**

把 `vi.mock('@/lib/knowledge-doc-api')` 换成导出的 `KnowledgeDocContext.Provider` + 组装 value 的 `renderPanel(valueOverrides)` 辅助函数；保留既有断言：各阶段渲染、忙碌态文案、确认前 flush、草稿防抖、`suspendedKey` 重挂载。新增：

```tsx
it('shows the stage from the six-step timeline', () => {
  // run.stage='document'、steps 中 review-document 为 waiting_user
  expect(screen.getByText('等待确认正文')).toBeInTheDocument()
})
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter web test -- knowledge-doc-panel`
Expected: FAIL（props 类型不符 / 找不到 provider）

- [ ] **Step 3: 实现**

面板内部改用 `useKnowledgeDocContext()`；阶段徽标文案改为：`running` 取 `STEP_LABELS[当前步骤] + '中'`、`suspended` 取 `等待确认大纲/正文`、`success` 取 `已保存`；`steps` 为空（旧 run）时回退到 `stage` 文案，不得崩溃。其余 UI 与交互保持（编辑器 key、800ms 防抖、确认先 flush）。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter web test -- knowledge-doc-panel`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/web/components/chat/knowledge-doc-panel.tsx apps/web/components/chat/knowledge-doc-panel.test.tsx
git commit -m "refactor(web): drive knowledge doc panel from the shared run provider"
```

---

### Task 6: 交付卡片 `KnowledgeDocExchange`

**Files:**
- Create: `apps/web/components/chat/knowledge-doc-exchange.tsx`
- Create: `apps/web/lib/knowledge-doc-preview.ts`
- Test: `apps/web/components/chat/knowledge-doc-exchange.test.tsx`
- Test: `apps/web/lib/knowledge-doc-preview.test.ts`

**Interfaces:**
- Produces（preview 纯函数）：

```ts
export function outlineSections(markdown: string): string[] // 去掉首个 H1 后的其余标题文本
export function documentPreview(markdown: string): { title: string; excerpt: string }
export function countCharacters(markdown: string): number // 去掉空白与 markdown 标记（# > - * `）后的字符数
export function formatCount(value: number): string // toLocaleString('zh-CN')
```

- Produces（卡片，纯 props，便于测试）：

```ts
export type KnowledgeDocExchangeProps = {
  run: KnowledgeDocRun
  latest: boolean // 最新 run 才可操作；其余只读
  editorDraft: { key: string; content: string } | null
  onOpenPanel: () => void
  onConfirm: () => Promise<void>
  onRetry: () => Promise<void>
}
export function KnowledgeDocExchange(props: KnowledgeDocExchangeProps): JSX.Element // 只渲染卡片
export function KnowledgeDocCommandBubble(): JSX.Element // 「/ 生成知识文档」用户气泡
```

**渲染规则：**
- 头部：`知识文档`、`步骤 {done+1}/6`（用 `activeStepIndex`）、状态 pill：`waiting_user` → 黑底"等待你确认"；`failed`/stale → destructive；`success` → 黑底"已保存"；其余 muted"进行中"。
- 时间线六步，用 `STEP_LABELS` 与 `run.steps`；`steps` 为空时按 `run.stage` 退化渲染。
- 文案（`stats.messageCount` 为 null 时省略"基于 N 条消息、"，`sourceCount` 为 0 时省略"和 M 个引用来源"）：
  - extract-history running：`正在整理本会话的内容…`
  - generate-outline running：`正在基于 18 条消息、5 个引用来源生成大纲…`
  - review-outline waiting_user：`大纲已生成，共 {outlineSections(content).length} 个章节。确认后继续生成正文。`
  - generate-document running：`正在按确认后的大纲生成正文…`
  - review-document waiting_user：`正文已生成，共 {formatCount(countCharacters(document))} 字。确认后保存为 Markdown。`
  - save-document running：`正在写入本地文件…`
  - success：标题 + `{字数} 字 · {引用数} 个引用来源 · 6 / 6 步完成` + 路径 + 复制路径
  - failed / stale：错误信息 + 重试
- 预览：`review-outline` 显示 `outlineSections(content).slice(0, 3)` 的 ol；`review-document` 显示 `documentPreview` 的标题 + 两行摘要；容器 `max-h-24 overflow-hidden` + 渐变遮罩，附“展开预览/收起预览”。
- 操作：`latest && status==='suspended'` → `打开大纲/打开正文` + `确认并继续/保存为 Markdown`；`latest && failed|stale` → `重试`；`success` 或 `!latest` → 仅 `打开面板`；`running` → 仅 `查看进度`（即打开面板）。
- 内容源：预览与确认使用 `editorDraft` 命中 `stageKey(run)` 的 content，否则用 `run.outline`/`run.document`。

- [ ] **Step 1: 写 preview 纯函数测试**

```ts
it('extracts sections and counts characters', () => {
  expect(outlineSections('# 标题\n## A\n### B\n- 列表')).toEqual(['A', 'B'])
  expect(documentPreview('# 题目\n第一行\n\n第二行')).toEqual({ title: '题目', excerpt: '第一行 第二行' })
  expect(countCharacters('# 题目\n正文 内容')).toBe(6)
})
```

- [ ] **Step 2: 写卡片测试**

至少六个用例：running、等待大纲、等待正文、已交付只读、失败重试、`stats.messageCount` 为 null 时文案省略“基于 N 条消息、”。断言按钮文案、pill 文案、时间线 done 数量、`onConfirm` 被调用、只读态没有“确认”按钮、预览“展开预览”切换。

- [ ] **Step 3: 运行确认失败**

Run: `pnpm --filter web test -- knowledge-doc-exchange knowledge-doc-preview`
Expected: FAIL（模块不存在）

- [ ] **Step 4: 实现**

按接口与渲染规则实现；样式复用原型中的结构（边框卡片、时间线点线、pill、预览遮罩），使用现有 Tailwind 变量（`bg-foreground text-background`、`text-destructive` 等）。`KnowledgeDocExchange` 不读取 context，动作全部由 props 注入。

- [ ] **Step 5: 运行确认通过**

Run: `pnpm --filter web test -- knowledge-doc-exchange knowledge-doc-preview`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add apps/web/components/chat/knowledge-doc-exchange.tsx apps/web/components/chat/knowledge-doc-exchange.test.tsx apps/web/lib/knowledge-doc-preview.ts apps/web/lib/knowledge-doc-preview.test.ts
git commit -m "feat(web): add in-chat delivery card for knowledge doc workflow"
```

---

### Task 7: 消息行插槽与锚点定位

**Files:**
- Modify: `apps/web/components/assistant-ui/elements/thread.aui.tsx`
- Modify: `apps/web/app/assistant.tsx`
- Modify: `apps/web/components/chat/knowledge-doc-exchange.tsx`（新增 slot 组件）
- Test: `apps/web/app/assistant.test.tsx`
- Test: `apps/web/components/chat/knowledge-doc-exchange.test.tsx`

**Interfaces:**
- Produces：`ThreadComponents` 增加 `ExchangeTail?: ComponentType<{ messageId: string | null }>`
- Produces：`Thread` / `ThreadRoot` / `ThreadMessage` 按此渲染：每条消息之后渲染 `<ExchangeTail messageId={id} />`；消息组顶部渲染 `<ExchangeTail messageId={null} />`
- Produces（exchange 模块）：

```ts
export function selectAnchoredRuns(
  runs: KnowledgeDocRun[],
  messageId: string | null,
): KnowledgeDocRun[] // 过滤 anchorMessageId === messageId（null 匹配 null），按创建时间正序（先 slice().reverse() 再返回，不修改入参）
export function KnowledgeDocExchangeSlot(props: { messageId: string | null }): JSX.Element
// 读取 useKnowledgeDocContext；每个 run 渲染 CommandBubble + Exchange：
//   latest = run.runId === runs[0]?.runId
//   onConfirm = confirm, onRetry = start, onOpenPanel = openPanel
```

- [ ] **Step 1: 写失败测试（选择器与 slot）**

```ts
it('selects runs by anchor in chronological order', () => {
  const runs = [makeRun({ runId: 'r2', anchorMessageId: 'm1' }), makeRun({ runId: 'r1', anchorMessageId: 'm1' })]
  expect(selectAnchoredRuns(runs, 'm1').map(run => run.runId)).toEqual(['r1', 'r2'])
  expect(selectAnchoredRuns(runs, 'm2')).toEqual([])
})

it('renders only the runs anchored to the message', () => {
  // KnowledgeDocContext.Provider 注入 runs；messageId='m1'
  // 断言出现 1 个命令气泡、1 张卡片；messageId='m9' 时断言为空
})

it('renders two cards for the same anchor with the older one read-only', () => {
  // runs = [r2(newest, running), r1(success)]，anchor 都为 'm1'
  // 断言卡片顺序 r1 → r2，且 r1 没有“确认”按钮
})
```

- [ ] **Step 2: 写失败测试（assistant 注入）**

在 `assistant.test.tsx` 增加：渲染 `Assistant`（沿用现有 runtime mock），断言注入的 `ExchangeTail` 在消息列表中按锚点渲染卡片（可用 mock 的 `KnowledgeDocContext`，或提供含 `anchorMessageId` 的 run 并断言卡片文案出现）。至少覆盖：命中锚点的消息后出现卡片；`anchorMessageId: null` 的 run 渲染在消息列表顶部。

- [ ] **Step 3: 运行确认失败**

Run: `pnpm --filter web test -- knowledge-doc-exchange assistant`
Expected: FAIL（`ExchangeTail` 未注入 / 选择器不存在）

- [ ] **Step 4: 实现**

- `thread.aui.tsx`：`ThreadMessage` 用 `useAuiState(s => s.message.id)` 取 id，渲染消息内容后追加 `ExchangeTail`；`ThreadRoot` 在 `<div data-slot="aui_message-group">` 内、`VirtualMessageList` 之前渲染 `messageId={null}`。
- `assistant.tsx`：`ThreadWithContextUsage` 里 `components` memo 增加 `ExchangeTail: KnowledgeDocExchangeSlot`；用 `useOptionalKnowledgeDocContext()`，无 Provider（如单测直接渲染 Assistant）时不注入插槽、不接管命令。
- 插槽为空时不渲染任何 DOM；未注入时行为不变。
- 注意：卡片是虚拟消息，不得调用 `thread.append`。

- [ ] **Step 5: 运行确认通过**

Run: `pnpm --filter web test -- knowledge-doc-exchange assistant`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add apps/web/components/assistant-ui/elements/thread.aui.tsx apps/web/app/assistant.tsx apps/web/components/chat/knowledge-doc-exchange.tsx apps/web/components/chat/knowledge-doc-exchange.test.tsx apps/web/app/assistant.test.tsx
git commit -m "feat(web): render knowledge doc exchange at its anchor message in the thread"
```

---

### Task 8: 工作区集成与全量验证

**Files:**
- Modify: `apps/web/components/chat/conversation-workspace.tsx`
- Test: `apps/web/components/chat/conversation-workspace.test.tsx`

**Interfaces:**
- Consumes: `KnowledgeDocProvider`（Task 4）、`KnowledgeDocPanel`（Task 5）、`KnowledgeDocExchangeSlot`（Task 7）
- Produces: 工作区不再持有 `handleKnowledgeDocCommand` / `knowledgeDocNonce`；`onOpenPanel` 由工作区提供（`setKnowledgeDocOpen(true)` + `docPanelRef.current?.expand()`）；`AssistantProps.onKnowledgeDocCommand` 移除，命令由 Assistant 从 context 取 `startOrOpen`。

- [ ] **Step 1: 改测试**

- 删除工作区里针对命令入口的用例（559-720 一带），把它们的精神移到 `knowledge-doc-context.test.tsx`（Task 4 已覆盖）。
- 新增：面板关闭时 run 卡片仍可通过 context 渲染（工作区 mock `KnowledgeDocPanel`，断言 `AssistantComponent` 收到 `onKnowledgeDocCommand` 不再是 prop 即可）；删除会话仍关闭面板。
- 断言 `KnowledgeDocProvider` 收到正确的 `resourceId/threadId`，`selectedId` 变化时重新载入 runs（mock `listKnowledgeDocRuns` 调用次数）。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter web test -- conversation-workspace`
Expected: FAIL（命令相关断言已移除 / provider 未接入）

- [ ] **Step 3: 实现**

- 用 `KnowledgeDocProvider` 包裹 `<Group>`（仅当 `resourceId` 与 `selectedId` 都存在；否则渲染原样分支）。
- 移除 `handleKnowledgeDocCommand`、`knowledgeDocNonce` 与 `lib/knowledge-doc-api` 的命令相关导入。
- `KnowledgeDocPanel` 只传 `onClose`。
- `Assistant` 不再接收 `onKnowledgeDocCommand`；`ThreadWithContextUsage` 用 `useOptionalKnowledgeDocContext()?.startOrOpen`，为 null 时保持不传命令（Assistant 单测无需 Provider）。

- [ ] **Step 4: 全量验证**

Run: `pnpm --filter agent test && pnpm --filter web test`
Expected: PASS

Run: `pnpm --filter agent typecheck && pnpm --filter web typecheck`
Expected: 无错误

Run: `pnpm --filter web lint`
Expected: 无错误

- [ ] **Step 5: 手动验证清单（本地起 dev 后）**

- `/生成知识文档` → 命令气泡与卡片出现在当前消息之后；
- 继续对话发送新消息 → 卡片仍留在原位置；
- 刷新页面 → 卡片回到原位置，阶段与刷新前一致；
- 在面板编辑大纲后点卡片"确认并继续" → 提交的是编辑后内容；
- 交付完成后卡片只读，面板仍可"重新生成"。

- [ ] **Step 6: Commit**

```bash
git add apps/web/components/chat/conversation-workspace.tsx apps/web/components/chat/conversation-workspace.test.tsx apps/web/app/assistant.tsx
git commit -m "feat(web): wire knowledge doc provider into the conversation workspace"
```

---

## 自检记录

- **Spec coverage**：锚点位置（Task 2/7）、六步时间线（Task 2/6）、上下文文案与 stats（Task 1/2/6）、卡片可操作（Task 4/6）、预览默认展开与 96px 截断（Task 6）、只读交付卡片（Task 6）、面板受控（Task 5）、工作区与命令入口（Task 4/8）、旧 run 兼容（Task 2/3/6）、切换会话守卫（Task 3）。
- **顺序依赖**：Task 1 → 2 → 3 → 4 →（5、6 可并行）→ 7 → 8。
- **命名一致性**：`anchorMessageId`、`steps`、`stats`、`stageKey`、`activeStepIndex`、`ExchangeTail`、`startOrOpen`、`selectAnchoredRuns` 在各 task 中同名。
