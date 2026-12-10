# 知识文档生成工作流 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task（用户规则：默认 Inline Execution，不用 worktree、不用 subagent-driven）。Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在会话之上增加"提取历史 → 大纲（人工确认）→ 正文（人工确认）→ 保存本地 markdown"的服务端工作流，前端以输入框 slash 命令唤起右侧 milkdown 编辑面板。

**Architecture:** Mastra Workflow（suspend/resume）持久化进度；自定义 Hono 路由包装 start/get/list/resume/draft；前端右侧栏轮询 run 状态，Crepe（milkdown）所见即所得编辑，草稿存 thread metadata 实现跨端恢复。

**Tech Stack:** @mastra/core 1.87（createWorkflow/createStep/suspend/startAsync/createWorkflowStateReader）、hono + zod、Next.js 16 + assistant-ui 0.15（TriggerPopover slash）、@milkdown/crepe、vitest + TDD。

**Spec:** `docs/superpowers/specs/2026-12-10-knowledge-doc-workflow-design.md`

## Global Constraints

- 工作流 id `knowledge-doc`；步骤 id `extract-history` / `generate-outline` / `generate-document` / `save-document`。
- 保存目录 env `KNOWLEDGE_DOCS_DIR`，默认 `./data/knowledge-docs`（相对路径用 `findProjectRoot()` 解析）。
- resume/草稿内容上限 `200_000` 字符，`min(1)`；标题 slug 截断 80 字符，空则 `knowledge-doc`。
- 错误约定：校验 400、归属/不存在 404、状态冲突 409、其余 500（沿用 conversation-routes 模式）。
- 轮询间隔 1.5s；running 超 120s 视为可能中断；草稿防抖 800ms。
- 大纲格式：首行 H1 标题 + H2 章节要点；title 取首个 H1，缺失回退 threadTitle。
- 测试：agent `vitest`（node 环境，`src/**/*.test.ts`）；web `vitest`（jsdom + `vitest.setup.ts`）；每个任务结束提交一次。
- 命令均在仓库根执行：agent 测试 `pnpm --filter agent test`，web 测试 `pnpm --filter web test`。

## Review Focus

1. 用户删掉大纲/正文的 H1 → title 回退 threadTitle/原标题，文件名仍安全非空（Task 1/2/4 测试覆盖）。
2. 会话只有工具错误、无有效文本 → run 失败且错误可读"会话暂无可生成的内容"（Task 1/4）。
3. 标题含 `/`、`\`、控制字符或全为非法字符 → 文件只落在配置目录内（Task 2）。
4. resume 载荷与挂起阶段不匹配/为空、run 非挂起态 → 400/409，run 不被破坏（Task 5/6）。
5. 切换会话后旧轮询响应迟到 → 不污染新会话状态；旧 run 的草稿不显示在新 run（Task 5/9）。

---

### Task 1: 会话转录提取（transcript + sources + 标题解析）

**Files:**
- Create: `apps/agent/src/mastra/workflows/knowledge-doc-transcript.ts`
- Test: `apps/agent/src/mastra/workflows/knowledge-doc-transcript.test.ts`

**Interfaces:**
- Consumes: `UIMessage`（`ai` v7）。
- Produces:
  - `export type DocSource = { title?: string; url: string }`
  - `export function buildTranscript(messages: UIMessage[]): { transcript: string; sources: DocSource[] }`
  - `export function firstHeadingTitle(markdown: string): string | null`

- [ ] **Step 1: 写失败测试**

测试用例（fixture 用 UIMessage 字面量）：
- user/assistant 的 text parts 拼接为 `**用户**：…` / `**助手**：…`，按消息顺序换行连接。
- assistant part `{ type: 'tool-web-search', state: 'output-available', output: { results: [{ title: 'T', url: 'https://a', snippet: 'S', ... }] } }` → transcript 含 `**引用（web-search）**：T https://a` 与 snippet；sources 含 `{ title: 'T', url: 'https://a' }`。
- part `{ type: 'tool-web-fetch', state: 'output-available', input: { url: 'https://b' }, output: { title: 'B', content: 'C', truncated: false, originalLength: 1 } }` → transcript 含 `**引用（web-fetch）**：B（https://b）` 与 content；sources 含 `{ title: 'B', url: 'https://b' }`。
- `{ type: 'source-url', url: 'https://a', title: 'T' }` part → 仅进 sources；sources 按 url 去重。
- 非 output-available 的 tool part、error part、reasoning part 忽略；空消息数组 → `{ transcript: '', sources: [] }`。
- `firstHeadingTitle('# 标题\n## A')` → `'标题'`；`'## A\n# B'` → `'B'`；`'无标题'` → `null`；`'#  空格  '` → `'空格'`。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter agent test knowledge-doc-transcript`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现**

纯函数，无副作用。遍历 parts 用类型判别；web-search output 按 `outputSchema`（`results[].title/url/snippet`）读取，web-fetch url 取自 `part.input.url`；防御性处理缺失字段（可选链 + 跳过）。`firstHeadingTitle` 逐行匹配 `/^#\s+(.+)$/`（仅 H1，不含 `##`）。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter agent test knowledge-doc-transcript`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/agent/src/mastra/workflows/knowledge-doc-transcript.*
git commit -m "feat(agent): knowledge doc transcript extraction"
```

---

### Task 2: 文件保存（slug、重名、目录解析）

**Files:**
- Create: `apps/agent/src/mastra/workflows/knowledge-doc-file.ts`
- Test: `apps/agent/src/mastra/workflows/knowledge-doc-file.test.ts`

**Interfaces:**
- Consumes: `findProjectRoot()`（`../storage-url`）。
- Produces:
  - `export function slugifyTitle(title: string): string`
  - `export function writeKnowledgeDoc(dir: string, title: string, document: string): { filePath: string; fileName: string }`
  - `export function resolveKnowledgeDocsDir(raw?: string, projectRoot?: string): string`

- [ ] **Step 1: 写失败测试**

- `slugifyTitle('你好 世界/Deep\\Seek:?*')` → 保留中日韩文字与字母数字，去除 `/ \ : ? *` 等非法字符，空白折叠为 `-`；`slugifyTitle('')`、`slugifyTitle('///')` → `'knowledge-doc'`；超长标题截断 80 字符（`Array.from`）。
- `writeKnowledgeDoc`：用 `mkdtempSync(join(tmpdir(), 'kd-'))` 临时目录；写入后 `readFileSync` 内容一致；同标题再写 → `fileName` 追加 `-2`，第三次 `-3`；`filePath` 为绝对路径且 `dirname(filePath) === dir`；目录不存在时自动创建。
- `resolveKnowledgeDocsDir(undefined, '/root')` → `'/root/data/knowledge-docs'`；`resolveKnowledgeDocsDir('/abs/docs')` → `'/abs/docs'`；`resolveKnowledgeDocsDir('./x', '/root')` → `'/root/x'`。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter agent test knowledge-doc-file`
Expected: FAIL

- [ ] **Step 3: 实现**

slug：去除控制字符与 `/ \ : * ? " < > |`，trim，空白→`-`，截断 80，空→`knowledge-doc`。write：`mkdirSync(recursive)` + `existsSync` 循环递增后缀 + `writeFileSync(utf8)`。resolve：`raw ?? './data/knowledge-docs'`，`isAbsolute` 判断后 `resolve(projectRoot ?? findProjectRoot(), raw)`。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter agent test knowledge-doc-file`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/agent/src/mastra/workflows/knowledge-doc-file.*
git commit -m "feat(agent): knowledge doc markdown file writer"
```

---

### Task 3: LLM 生成器

**Files:**
- Create: `apps/agent/src/mastra/workflows/knowledge-doc-generator.ts`
- Test: `apps/agent/src/mastra/workflows/knowledge-doc-generator.test.ts`

**Interfaces:**
- Consumes: `DocSource`（Task 1）、`MastraModelConfig`（`@mastra/core/llm`）、`createOpenAICompatibleModel`（`../model`，测试用）。
- Produces:
  - `export type KnowledgeDocGenerator = { generateOutline(input: { threadTitle: string; transcript: string; sources: DocSource[] }): Promise<string>; generateDocument(input: { transcript: string; sources: DocSource[]; outline: string }): Promise<string> }`
  - `export function createKnowledgeDocGenerator(opts: { model: MastraModelConfig }): KnowledgeDocGenerator`

- [ ] **Step 1: 写失败测试**

用 `createOpenAICompatibleModel({ baseURL: 'http://test.local', modelId: 'test-model', fetchImpl })`，fake fetch 捕获请求体并返回 OpenAI chat completion JSON（`choices[0].message.content = '# 标题\n## 章节'`）。断言：
- `generateOutline` 返回 content 文本；请求体 messages 中包含 transcript 与 threadTitle。
- `generateDocument` 请求体包含 outline 与 transcript；返回 content。
- sources 的 url 出现在提示词中。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter agent test knowledge-doc-generator`
Expected: FAIL

- [ ] **Step 3: 实现**

内部 `new Agent({ id: 'knowledge-doc-writer', name: 'Knowledge Doc Writer', instructions, model })`（无 memory/tools），`agent.generate(prompt)` 取 `.text`。instructions 固定文案：输出纯 markdown 不带代码围栏；语言与会话一致；大纲为 H1 标题 + H2 章节要点列表；正文忠实于会话与引用、保留来源 URL、不虚构。两个方法各自拼装用户提示词（嵌入 transcript/sources/outline）。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter agent test knowledge-doc-generator`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/agent/src/mastra/workflows/knowledge-doc-generator.*
git commit -m "feat(agent): knowledge doc LLM generator"
```

---

### Task 4: 工作流组装（suspend/resume 全链路）

**Files:**
- Create: `apps/agent/src/mastra/workflows/knowledge-doc.ts`
- Test: `apps/agent/src/mastra/workflows/knowledge-doc.test.ts`

**Interfaces:**
- Consumes: Task 1/2/3 全部导出；`ConversationMemory`（`../../server/conversation-service`）；`toAISdkMessages`（`@mastra/ai-sdk/ui`）；`createWorkflow/createStep`（`@mastra/core/workflows`）。
- Produces:
  - `export const KNOWLEDGE_DOC_WORKFLOW_ID = 'knowledge-doc'`
  - `export function createKnowledgeDocWorkflow(opts: { getMemory: () => Promise<ConversationMemory>; generator: KnowledgeDocGenerator; docsDir: string })`（返回 `.commit()` 后的 Workflow）
  - `export type KnowledgeDocWorkflow = ReturnType<typeof createKnowledgeDocWorkflow>`

- [ ] **Step 1: 写失败测试（集成：真实 workflow + fake 依赖）**

fake：`FakeMemory`（参照 `conversation-routes.test.ts` 的 FakeConversationMemory，实现 getThreadById/recall/updateThread 即可）；fake generator 返回固定 markdown 并计数；docsDir 用临时目录。用例：
- `run.start({ inputData: { resourceId, threadId } })` → `status === 'suspended'`，`result.suspended[0]` 末位为 `'generate-outline'`；generator.outline 调用 1 次。
- `run.resume({ step: 'generate-outline', resumeData: { outline: '# 新标题\n## A' } })` → suspended 于 `generate-document`；generator.outline 不再增加（resume 不重复生成）。
- `run.resume({ step: 'generate-document', resumeData: { document: '# 最终标题\n正文' } })` → `status === 'success'`；`result.filePath` 文件存在、内容为编辑后正文；文件名含 `最终标题`（title 取编辑后正文 H1）。
- 空会话（recall 返回 []）→ start 后 `status === 'failed'`，error 含 `会话暂无可生成的内容`。
- thread 归属不符 → failed，error 含 not found 语义。
- 大纲无 H1（fake generator 返回 `## 只有章节`）→ resume document 后保存文件名回退 threadTitle slug。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter agent test knowledge-doc.test`
Expected: FAIL

- [ ] **Step 3: 实现工作流**

`createWorkflow({ id: KNOWLEDGE_DOC_WORKFLOW_ID, inputSchema: z.object({ resourceId: z.string(), threadId: z.string() }), outputSchema: z.object({ filePath: z.string(), fileName: z.string(), savedAt: z.string() }) })`，四步 `.then()` 串行：
- `extract-history`：`getMemory()` → `getThreadById` 校验归属（不符抛 `ConversationNotFoundError`）→ `recall({ threadId, perPage: false, orderBy: { field: 'createdAt', direction: 'ASC' } })` → `toAISdkMessages(messages, { version: 'v7' })` → `buildTranscript`；transcript 为空抛 `Error('会话暂无可生成的内容')`；输出 `{ threadTitle: thread.title ?? '新会话', transcript, sources }`。
- `generate-outline`：input=上步输出；`resumeSchema/suspendSchema = z.object({ outline: z.string() })`；outputSchema 透传 `{ outline, threadTitle, transcript, sources }`。execute：`resumeData?.outline` 存在 → 直接返回 `{ ...inputData, outline: resumeData.outline }`；否则 `return await suspend({ outline: await generator.generateOutline(inputData) })`。
- `generate-document`：`resumeSchema { document }`、`suspendSchema { document, title }`、output `{ document, title }`。title = `firstHeadingTitle(inputData.outline) ?? inputData.threadTitle`；resume 时 title = `firstHeadingTitle(resumeData.document) ?? title`；否则生成后 `suspend({ document, title })`。
- `save-document`：`writeKnowledgeDoc(docsDir, title, document)` + `savedAt: new Date().toISOString()`。
- 各步 resumeSchema 的内容长度校验放在 service/route 层（Task 5/6），步骤内 schema 仅 `z.string()`。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter agent test knowledge-doc.test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/agent/src/mastra/workflows/knowledge-doc.*
git commit -m "feat(agent): knowledge doc workflow with suspend/resume"
```

---

### Task 5: KnowledgeDocService（DTO 映射、归属、草稿、冲突）

**Files:**
- Create: `apps/agent/src/server/knowledge-doc-service.ts`
- Test: `apps/agent/src/server/knowledge-doc-service.test.ts`

**Interfaces:**
- Consumes: `KnowledgeDocWorkflow`（Task 4）、`ConversationMemory/ConversationNotFoundError/ConversationValidationError`（conversation-service）、`createWorkflowStateReader`（`@mastra/core/workflows`）。
- Produces:
  - `export type KnowledgeDocRun = { runId: string; threadId: string; status: 'running' | 'suspended' | 'success' | 'failed'; stage: 'outline' | 'document' | 'saved' | null; outline: string | null; document: string | null; title: string | null; draft: string | null; result: { filePath: string; fileName: string } | null; error: string | null }`
  - `export class KnowledgeDocConflictError extends Error { readonly status = 409 }`
  - `export class KnowledgeDocService { constructor(deps: { getMemory: () => Promise<ConversationMemory>; getWorkflow: () => Promise<KnowledgeDocWorkflow> }); start(resourceId, threadId): Promise<{ runId: string }>; get(resourceId, runId): Promise<KnowledgeDocRun>; list(resourceId, threadId): Promise<KnowledgeDocRun[]>; resume(resourceId, runId, payload: { outline?: string; document?: string }): Promise<{ runId: string }>; saveDraft(resourceId, runId, content: string): Promise<void> }`

- [ ] **Step 1: 写失败测试（真实 workflow + fake memory/generator，参照 Task 4 fixture）**

- start → get：`status 'suspended'`、`stage 'outline'`、`outline` 为生成内容、`document null`、`draft null`、`threadId` 正确。
- resume(outline) 后 get：`stage 'document'`、`outline` 为编辑后内容、`document` 为生成内容。
- resume(document) 后 get：`status 'success'`、`stage 'saved'`、`result.filePath/fileName`。
- saveDraft 后 get：`draft` 为草稿内容；resume 后 get：`draft null`（metadata 已清）；**新建第二个 run 后旧草稿不返回**（draft.runId 不匹配）。
- 归属：`get(otherResource, runId)` 抛 ConversationNotFoundError；`start` 对他人 thread 同样。
- 冲突：对 success/running 态 run resume → KnowledgeDocConflictError；suspended(outline) 时传 `{ document }` 或 `{}` 或空串 → ConversationValidationError；超长（200_001 字符）→ ConversationValidationError。
- list：同 thread 两个 run 倒序返回；他人 thread 的 run 不出现（snapshot inputData.threadId 复核）。
- running 态 stage 推导：startAsync 后立刻 get（generator 用可控 deferred promise 挂住）→ `status 'running'`、`stage 'outline'`。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter agent test knowledge-doc-service`
Expected: FAIL

- [ ] **Step 3: 实现**

- start：ownedThread 校验 → `createRun({ resourceId })` → `startAsync({ inputData })`。
- get：`getWorkflowRunById(runId)`，null 或 `resourceId` 不符 → NotFound；用 `createWorkflowStateReader(snapshot)` 读挂起步/payload/步骤输出（访问器名以 `node_modules/@mastra/core/dist/docs/references/reference-workflows-workflow-state-reader.md` 为准）；stage：挂起步末位 id 映射，success→`saved`，running→generate-outline 已有输出则 `document` 否则 `outline`，failed→null；outline/document/title 从对应 suspendPayload 或步骤输出取；error 从 snapshot 失败信息取；draft 读 thread metadata `knowledgeDocDraft`，仅当 suspended 且 runId 匹配。
- list：`listWorkflowRuns({ resourceId })` → 逐条复核 snapshot 的 inputData.threadId（位置以真实 snapshot 为准，测试锁定）→ 映射 DTO → createdAt 倒序。
- resume：get snapshot → 非 suspended 抛 Conflict；挂起步决定唯一合法键（outline/document），payload 恰好含该键且 `1..200_000` 字符，否则 Validation；`createRun({ runId })` 后 `void run.resume({ resumeData }).catch(() => {})`；清 draft（`updateThread` 合并 metadata，保留 titleSource）；返回 `{ runId }`。
- saveDraft：归属 + suspended 校验；content `1..200_000`；`updateThread` 合并 `knowledgeDocDraft: { runId, content }`。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter agent test knowledge-doc-service`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/agent/src/server/knowledge-doc-service.*
git commit -m "feat(agent): knowledge doc run service with drafts"
```

---

### Task 6: 路由 + Mastra 注册 + 配置

**Files:**
- Create: `apps/agent/src/server/knowledge-doc-routes.ts`
- Test: `apps/agent/src/server/knowledge-doc-routes.test.ts`
- Modify: `apps/agent/src/mastra/index.ts`、`apps/agent/src/mastra/index.test.ts`、`.env.example`

**Interfaces:**
- Consumes: Task 4/5 全部导出。
- Produces: `export function createKnowledgeDocRoutes(deps: { getMemory: () => Promise<ConversationMemory>; getWorkflow: () => Promise<KnowledgeDocWorkflow> }): ApiRoute[]`；index.ts 导出 `knowledgeDocWorkflow`。

- [ ] **Step 1: 写失败测试（Hono app 挂路由，真实 workflow + fakes，参照 conversation-routes.test.ts）**

- `POST /knowledge-docs/runs` `{ resourceId, threadId }` → 201 `{ runId }`；缺 threadId → 400；他人 thread → 404。
- `GET /knowledge-docs/runs/:runId?resourceId=` → 200 `{ run: DTO }`；错误 resourceId → 404；未知 runId → 404。
- `GET /knowledge-docs/runs?resourceId&threadId` → 200 `{ runs: [...] }`。
- `POST .../resume` `{ resourceId, outline }` → 202 `{ runId }`；非挂起 → 409；错键/空内容 → 400。
- `PATCH .../draft` `{ resourceId, content }` → 204，随后 GET run 含 draft；非挂起 → 409。
- 非法 JSON body → 400。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter agent test knowledge-doc-routes`
Expected: FAIL

- [ ] **Step 3: 实现路由**

zod schema 与错误映射完全沿用 conversation-routes 模式（parseWith/parseJson/errorResponse），errorResponse 增加 `KnowledgeDocConflictError → 409`。resume body：`{ resourceId, outline: z.string().optional(), document: z.string().optional() }`，键匹配校验在 service。

- [ ] **Step 4: 注册与配置**

index.ts：`createKnowledgeDocGenerator({ model })`、`resolveKnowledgeDocsDir(process.env.KNOWLEDGE_DOCS_DIR)`、`createKnowledgeDocWorkflow({ getMemory, generator, docsDir })`；`new Mastra({ ..., workflows: { knowledgeDoc: knowledgeDocWorkflow }, server.apiRoutes: [...现有, ...createKnowledgeDocRoutes({ getMemory, getWorkflow: async () => knowledgeDocWorkflow })] })`。`.env.example` 追加 `KNOWLEDGE_DOCS_DIR=./data/knowledge-docs`。index.test.ts 增加断言：`mastra.getWorkflow('knowledgeDoc')` 存在且 id 为 `knowledge-doc`。

- [ ] **Step 5: 运行确认通过（含回归）**

Run: `pnpm --filter agent test && pnpm --filter agent typecheck`
Expected: 全部 PASS

- [ ] **Step 6: Commit**

```bash
git add apps/agent/src/server/knowledge-doc-routes.* apps/agent/src/mastra/index.ts apps/agent/src/mastra/index.test.ts .env.example
git commit -m "feat(agent): knowledge doc API routes and workflow registration"
```

---

### Task 7: Web API 客户端

**Files:**
- Modify: `apps/web/lib/api.ts`（仅给 `request` 加 `export`）
- Create: `apps/web/lib/knowledge-doc-api.ts`
- Test: `apps/web/lib/knowledge-doc-api.test.ts`

**Interfaces:**
- Consumes: `request<T>(path, init, fetchImpl?)`（api.ts 导出）。
- Produces（与后端 DTO 一致）：
  - `export type KnowledgeDocRun = { runId: string; threadId: string; status: 'running' | 'suspended' | 'success' | 'failed'; stage: 'outline' | 'document' | 'saved' | null; outline: string | null; document: string | null; title: string | null; draft: string | null; result: { filePath: string; fileName: string } | null; error: string | null }`
  - `startKnowledgeDocRun(resourceId, threadId, fetchImpl?): Promise<{ runId: string }>`
  - `listKnowledgeDocRuns(resourceId, threadId, fetchImpl?): Promise<KnowledgeDocRun[]>`
  - `getKnowledgeDocRun(resourceId, runId, fetchImpl?): Promise<KnowledgeDocRun>`
  - `resumeKnowledgeDocRun(resourceId, runId, payload: { outline?: string; document?: string }, fetchImpl?): Promise<{ runId: string }>`
  - `saveKnowledgeDocDraft(resourceId, runId, content, fetchImpl?): Promise<void>`

- [ ] **Step 1: 写失败测试（mock fetchImpl，参照 api.test.ts）**

断言各函数的 URL（`/knowledge-docs/runs…` + encodeURIComponent）、method、JSON body、响应解包（`{ run }` / `{ runs }` / `{ runId }`）；204 → undefined；非 2xx 抛 ConversationApiError 且带后端 error 文案。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter web test knowledge-doc-api`
Expected: FAIL

- [ ] **Step 3: 实现**

薄封装 `request`；api.ts 仅加 export 关键字，不改行为。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter web test knowledge-doc-api api.test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/api.ts apps/web/lib/knowledge-doc-api.*
git commit -m "feat(web): knowledge doc API client"
```

---

### Task 8: Crepe 编辑器封装

**Files:**
- Modify: `apps/web/package.json`（新增依赖）
- Create: `apps/web/components/knowledge-doc/markdown-editor.tsx`
- Test: `apps/web/components/knowledge-doc/markdown-editor.test.tsx`

**Interfaces:**
- Produces: `export function MarkdownEditor(props: { defaultValue: string; onChange: (markdown: string) => void }): ReactElement`（'use client'）。

- [ ] **Step 1: 安装依赖**

Run: `pnpm --filter web add @milkdown/crepe`
Expected: package.json 出现依赖，lockfile 更新。

- [ ] **Step 2: 写失败测试（vi.mock('@milkdown/crepe')）**

FakeCrepe 类记录构造参数（root/defaultValue）、create/destroy 调用，暴露 `emitChange(md)` 模拟内容变化。断言：
- mount 后 create 被调用，构造 defaultValue 正确；
- emitChange('# 新') → onChange 收到 `'# 新'`；
- unmount → destroy 被调用；
- onChange 引用变化不重建编辑器（create 仍 1 次）。

- [ ] **Step 3: 运行确认失败**

Run: `pnpm --filter web test markdown-editor`
Expected: FAIL

- [ ] **Step 4: 实现**

useRef 容器 div + useEffect（空依赖）内 `new Crepe({ root, defaultValue })` → `create()`；onChange 存 ref 避免重建；内容变化订阅用 Crepe 的 `onMarkdownChange`（若包内类型无此 API，用 `@milkdown/kit` plugin-listener 兜底，以包内类型为准）；cleanup `destroy()`。样式引入 `@milkdown/crepe/theme/common/style.css` 与 frame 主题 css；暗色跟随 next-themes（frame-dark 或 CSS 变量，实现时择一）。组件保持薄封装，阶段切换由父级 key 重挂载。

- [ ] **Step 5: 运行确认通过**

Run: `pnpm --filter web test markdown-editor`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add apps/web/package.json pnpm-lock.yaml apps/web/components/knowledge-doc/
git commit -m "feat(web): milkdown crepe markdown editor wrapper"
```

---

### Task 9: run 状态 hook（加载、轮询、动作、过期防护）

**Files:**
- Create: `apps/web/components/chat/use-knowledge-doc-run.ts`
- Test: `apps/web/components/chat/use-knowledge-doc-run.test.ts`

**Interfaces:**
- Consumes: Task 7 全部 API 函数。
- Produces:
  - `export function useKnowledgeDocRun(opts: { resourceId: string; threadId: string; pollIntervalMs?: number; staleAfterMs?: number }): { run: KnowledgeDocRun | null; loading: boolean; error: string | null; stale: boolean; start: () => Promise<void>; resume: (payload: { outline?: string; document?: string }) => Promise<void>; saveDraft: (content: string) => Promise<void> }`
  - 默认 `pollIntervalMs = 1500`、`staleAfterMs = 120_000`。

- [ ] **Step 1: 写失败测试（vi.mock('@/lib/knowledge-doc-api') + renderHook + vi.useFakeTimers）**

- 挂载：list 返回 [runA(suspended)] → `run === runA`、loading false；list 返回 [] → run null。
- run 为 running：每 1500ms get 一次；get 返回 suspended 后不再轮询（advance 后调用次数不变）。
- start：调 api.start 后 get 刷新 run；resume：调 api.resume 后 get 刷新；saveDraft 透传。
- 切换 threadId：重新 list；**旧 thread 的迟到 get/list 响应被丢弃**（用 deferred promise 在切换后 resolve，断言 run 仍为新 thread 数据）。
- running 持续超过 120s（fake timers advance）→ `stale === true`；进入 suspended → false。
- api 抛错 → `error` 为错误消息；卸载后定时器清理（advance 不触发新调用）。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter web test use-knowledge-doc-run`
Expected: FAIL

- [ ] **Step 3: 实现**

useEffect([resourceId, threadId]) 内 active 标志 + list 加载；run.status === 'running' 时 setInterval 轮询 get，状态离开 running 即清；start/resume 成功后主动 get 刷新；stale 用 running 起始时间戳 + 轮询 tick 计算；所有 setState 前检查 active。错误统一 `error instanceof Error ? message : String(error)`。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter web test use-knowledge-doc-run`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/web/components/chat/use-knowledge-doc-run.*
git commit -m "feat(web): knowledge doc run polling hook"
```

---

### Task 10: 右侧栏面板

**Files:**
- Create: `apps/web/components/chat/knowledge-doc-panel.tsx`
- Test: `apps/web/components/chat/knowledge-doc-panel.test.tsx`

**Interfaces:**
- Consumes: Task 9 hook、Task 8 `MarkdownEditor`。
- Produces: `export function KnowledgeDocPanel(props: { resourceId: string; threadId: string; onClose: () => void }): ReactElement`。

- [ ] **Step 1: 写失败测试（mock api + mock MarkdownEditor 为受控 textarea）**

`vi.mock('@/components/knowledge-doc/markdown-editor')` → 渲染 `<textarea data-testid="md-editor" value={defaultValue} onChange={e => onChange(e.target.value)} />`（注意：mock 用 defaultValue 初始化内部 state，模拟真实编辑器）。用例：
- 无 run：空态 + "开始生成"按钮 → 点击调 start。
- running + stage outline：文案"正在生成大纲…"，无编辑器；stage document："正在生成文档…"。
- suspended outline：编辑器值为 `draft ?? outline`（有 draft 优先）；按钮"确认大纲并生成文档"。
- 编辑后 800ms 内不调 saveDraft，超过后调且内容为编辑值（fake timers）。
- 点击确认：resume 收到 `{ outline: 编辑后内容 }`（document 阶段为 `{ document: … }`）。
- success：展示 `result.filePath`，"重新生成"按钮调 start。
- failed：展示 error，"重试"调 start。
- stale：展示中断提示与重试。
- 关闭按钮（aria-label "关闭知识文档面板"）→ onClose。
- threadId 变化：编辑器内容切换为新 run 的 payload（key 重挂载）。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter web test knowledge-doc-panel`
Expected: FAIL

- [ ] **Step 3: 实现**

面板用 hook 取 run/动作；本地 `content` state 在 run 进入 suspended 时初始化为 `draft ?? (stage === 'outline' ? outline : document)`；编辑器 onChange → setContent + 防抖 800ms saveDraft；确认动作取消防抖、`resume({ [stage]: content })`；busy（loading 或动作进行中）禁用按钮。布局：`aside` 宽 `w-[480px] shrink-0 border-l`，头部标题"知识文档"+阶段徽标+关闭按钮，中部编辑器/忙碌态/空态，底部动作区。MarkdownEditor 以 `key={run.runId + stage}` 挂载。样式沿用现有 tailwind 语义色（bg-background/text-foreground/border 等）。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter web test knowledge-doc-panel`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/web/components/chat/knowledge-doc-panel.*
git commit -m "feat(web): knowledge doc side panel"
```

---

### Task 11: slash 命令入口

**Files:**
- Create: `apps/web/components/assistant-ui/elements/slash-command.aui.tsx`
- Modify: `apps/web/components/assistant-ui/elements/thread.aui.tsx`（ThreadProps/ThreadRoot/Composer）、`apps/web/app/assistant.tsx`（AssistantProps 透传）
- Test: `apps/web/app/assistant.slash.test.tsx`

**Interfaces:**
- Consumes: `ComposerPrimitive.TriggerPopoverRoot/TriggerPopover/TriggerPopoverCategories/TriggerPopoverItems`、`TriggerAdapter`（@assistant-ui/react、@assistant-ui/core）。
- Produces:
  - `export const KNOWLEDGE_DOC_COMMAND_ID = 'knowledge-doc'`
  - `export const KnowledgeDocSlashCommand: FC<{ onExecute: () => void }>`（slash-command.aui.tsx）
  - `ThreadProps.onKnowledgeDocCommand?: () => void`；`AssistantProps.onKnowledgeDocCommand?: () => void`

- [ ] **Step 1: 写失败测试（参照 assistant.test.tsx：真实 Assistant + mock virtual/api）**

render `<Assistant … onKnowledgeDocCommand={spy} />`：
- 在 `getByLabelText('Message input')` 输入 `/` → `await screen.findByText('生成知识文档')` 出现。
- 点击该项 → spy 调用 1 次；输入框值清空；不产生新用户消息（screen.queryByText 输入的文本不存在）。
- 输入普通文本回车仍正常发送（回归）。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter web test assistant.slash`
Expected: FAIL

- [ ] **Step 3: 实现**

- slash-command.aui.tsx：静态 adapter（categories 单分类"命令"；categoryItems 单项 `{ id: KNOWLEDGE_DOC_COMMAND_ID, label: '生成知识文档', description: '从当前会话生成 markdown 知识文档' }`，字段以 `@assistant-ui/core` TriggerItem 类型为准）；组件渲染 `<ComposerPrimitive.TriggerPopover char="/" adapter={…}>` + `<TriggerPopover.Action onExecute={onExecute} removeOnExecute />` + Categories/Items 渲染（样式对齐 thread.aui.tsx 现有 suggestion 风格）。
- thread.aui.tsx：`ThreadProps` 增加 `onKnowledgeDocCommand`，经 ThreadRoot 传入 Composer；Composer 内用 `ComposerPrimitive.TriggerPopoverRoot` 包裹现有 Root 内容，并在 callback 存在时渲染 `<KnowledgeDocSlashCommand onExecute={…} />`。
- assistant.tsx：AssistantProps 增加同名可选 prop，经 ThreadWithContextUsage 传给 Thread（保持 components useMemo 依赖稳定）。

- [ ] **Step 4: 运行确认通过（含回归）**

Run: `pnpm --filter web test assistant`
Expected: PASS（assistant.test.tsx 与 assistant.slash.test.tsx）

- [ ] **Step 5: Commit**

```bash
git add apps/web/components/assistant-ui/elements/slash-command.aui.tsx apps/web/components/assistant-ui/elements/thread.aui.tsx apps/web/app/assistant.tsx apps/web/app/assistant.slash.test.tsx
git commit -m "feat(web): slash command entry for knowledge doc"
```

---

### Task 12: 工作区集成

**Files:**
- Modify: `apps/web/components/chat/conversation-workspace.tsx`
- Test: `apps/web/components/chat/conversation-workspace.test.tsx`（扩展）

**Interfaces:**
- Consumes: Task 7 `listKnowledgeDocRuns/startKnowledgeDocRun`、Task 10 `KnowledgeDocPanel`、Task 11 `AssistantProps.onKnowledgeDocCommand`。
- Produces: 无新导出（行为变更）。

- [ ] **Step 1: 写失败测试（扩展现有测试文件）**

mock：`vi.mock('@/lib/knowledge-doc-api')`；`vi.mock('./knowledge-doc-panel')` → 渲染 `<div data-testid="knowledge-doc-panel" data-thread={props.threadId} />`。用例（通过 capturedProps 取 `onKnowledgeDocCommand` 触发）：
- 无活跃 run（list 返回 []）：触发命令 → start 被调 → 面板出现且 data-thread 为当前会话。
- 最新 run 为 suspended/running：触发命令 → start 不调，面板出现。
- 最新 run 为 success/failed：触发命令 → start 被调（视为无活跃）。
- 面板 onClose（mock 面板暴露按钮触发 props.onClose）→ 面板消失。
- 删除当前会话 → 面板关闭。
- 切换会话（面板开着）→ data-thread 更新为新会话。
- 命令执行中 list/start 抛错 → 现有 error alert 展示。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter web test conversation-workspace`
Expected: 新用例 FAIL

- [ ] **Step 3: 实现**

新增 `knowledgeDocOpen` state；`handleKnowledgeDocCommand`：guard resourceId/selectedId → `listKnowledgeDocRuns` → 最新 run status 为 running/suspended 则跳过 start，否则 `startKnowledgeDocRun` → `setKnowledgeDocOpen(true)`；错误走现有 setError。flex 根布局 main 之后条件渲染 `<KnowledgeDocPanel resourceId threadId={selectedId} onClose={…} />`；`handleDelete` 中删除的是当前会话时关闭面板；AssistantComponent 传 `onKnowledgeDocCommand={handleKnowledgeDocCommand}`。

- [ ] **Step 4: 运行确认通过（含回归）**

Run: `pnpm --filter web test conversation-workspace`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/web/components/chat/conversation-workspace.tsx apps/web/components/chat/conversation-workspace.test.tsx
git commit -m "feat(web): workspace integration for knowledge doc panel"
```

---

### Task 13: 全量验证

**Files:** 无新增（修复按触及文件提交）

- [ ] **Step 1: agent 全量**

Run: `pnpm --filter agent test && pnpm --filter agent typecheck`
Expected: 全部 PASS

- [ ] **Step 2: web 全量**

Run: `pnpm --filter web test && pnpm --filter web typecheck && pnpm --filter web lint`
Expected: 全部 PASS

- [ ] **Step 3: 修复发现的问题并复跑对应命令，提交修复**

```bash
git add -A && git commit -m "fix: knowledge doc workflow verification fixes"
```

- [ ] **Step 4: 手动冒烟（可选，需真实模型 env）**

`pnpm --filter agent dev` + `pnpm --filter web dev`，浏览器输入 `/` 选择命令，走完 大纲→编辑→确认→正文→编辑→保存，确认 `data/knowledge-docs/` 生成文件、刷新后面板恢复进度。