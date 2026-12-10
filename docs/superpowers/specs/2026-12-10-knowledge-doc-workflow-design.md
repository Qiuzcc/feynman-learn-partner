# 知识文档生成工作流设计

日期：2026-12-10
状态：待批准

## 背景与意图

当前项目是一个 Mastra agent + Next.js（assistant-ui）的个人助手聊天应用。用户希望把有价值的会话沉淀为知识文档：在会话之上增加一条"知识文档生成"工作流，从会话历史（用户消息、模型回复、会话内 web-search/web-fetch 引用资料）生成内容大纲，用户查看调整后，再生成完整文档，用户再次查看调整后保存为本地 markdown 文件。

选择服务端工作流（Mastra Workflow suspend/resume）而非纯前端状态机的原因：后续服务端要上云、支持跨端，进度与内容必须持久化在服务端。

## 目标

- 一条可挂起/恢复的服务端工作流：提取历史 → 生成大纲 → 等用户确认 → 生成文档 → 等用户确认 → 保存 markdown。
- 会话区右侧新增右侧栏，用 milkdown（Crepe）做所见即所得编辑，大纲与正文两个阶段都在其中查看和调整。
- 入口为输入框 slash 命令（`/生成知识文档`），不做显式按钮。
- 刷新页面、切换设备后能恢复到当前阶段与最近编辑内容（草稿服务端持久化）。
- 保存输出为 agent 服务端本地 markdown 文件，目录可配置。

## 非目标

- 不做逐字流式写入编辑器（生成期间显示忙碌态，完成后整篇载入）。
- 不做文档管理列表、已保存文件的再次编辑/删除 UI（重新生成即新运行）。
- 不做 PDF/HTML 导出、不做用户外部资料上传（引用资料仅来自会话内搜索/抓取结果）。
- 不做超出 resourceId 归属校验的鉴权。

## 反目标（即使功能可用也算失败）

- 生成过程阻塞聊天主流程。
- 用户已编辑的内容在刷新后丢失。
- 标题 slug 未净化导致写出配置目录之外的文件。

## 约束

- 复用现有 service + registerApiRoute 模式与错误处理约定（400/404/500，zod 校验）。
- Mastra 1.87：`createWorkflow/createStep`、`suspend()/resumeData`、`createRun({ resourceId })`、`startAsync()`、`getWorkflowRunById()`、`listWorkflowRuns({ resourceId })`、`createWorkflowStateReader()` 均已验证可用。
- assistant-ui 0.15.x 原生支持 slash 触发：`ComposerPrimitive.TriggerPopoverRoot` + `TriggerPopover char="/"` + `TriggerPopover.Action`（`onExecute`、`removeOnExecute`），adapter 为同步 `TriggerAdapter`（categories/categoryItems）。
- milkdown 侧使用官方开箱即用的 `@milkdown/crepe`（vanilla API，React 用 useEffect 封装），新增 web 依赖。
- 测试：两端 vitest + TDD；web 端 jsdom 下 Crepe/ProseMirror 不可靠，编辑器组件在测试中 mock。

## 方案对比

- 方案 A（选定）：Mastra Workflow suspend/resume。状态持久化在 Mastra storage，天然支持跨端恢复与后续上云；代价是需要 run 查询/恢复 API 与前端轮询对接。
- 方案 B（否决）：无状态 API + 前端状态机 + localStorage 草稿。实现最简，但进度与草稿只在浏览器本地，与"上云、跨端"的诉求冲突。

## 总体流程

```
输入框输入 "/" → 选择"生成知识文档"
  → 打开右侧栏；若该会话无进行中的运行则创建并启动 run
  → [extract-history] 提取历史与引用资料
  → [generate-outline] LLM 生成大纲 → suspend({ outline })
  → 右侧栏 milkdown 展示大纲，用户编辑（草稿自动保存到服务端）
  → 用户点"确认大纲并生成文档" → resume({ outline: 编辑后内容 })
  → [generate-document] LLM 基于历史+大纲生成正文 → suspend({ document, title })
  → 右侧栏 milkdown 展示正文，用户编辑（草稿自动保存）
  → 用户点"保存为 Markdown" → resume({ document: 编辑后内容 })
  → [save-document] 写入本地 .md 文件 → run success
  → 右侧栏展示保存路径
```

## 后端设计（apps/agent）

### 工作流 `src/mastra/workflows/knowledge-doc.ts`

工厂 `createKnowledgeDocWorkflow({ getMemory, generator, docsDir })`，workflow id `knowledge-doc`，inputSchema `{ resourceId, threadId }`，outputSchema `{ filePath, fileName, savedAt }`。步骤串行 `.then()`：

1. `extract-history`
   - 校验 thread 归属（`memory.getThreadById`，resourceId 不符抛 404 语义错误）。
   - `memory.recall({ threadId, perPage: false, orderBy createdAt ASC })`，经 `toAISdkMessages` 转 UIMessage 后提取：
     - user/assistant 的 text parts → 带角色标签的 transcript（`**用户**：…` / `**助手**：…`）；
     - web-search/web-fetch 工具 part 的结果与 source-url parts → 引用文本并入 transcript，来源去重为 `sources: { title?, url }[]`。
     - part 具体形态参照 web 端 `renderable-messages.ts` 的现有处理。
   - 无任何有效内容时使运行失败，错误信息"会话暂无可生成的内容"。
   - 输出 `{ threadTitle, transcript, sources }`。
2. `generate-outline`
   - resumeSchema/suspendSchema `{ outline: string }`；输出 `{ outline, threadTitle, transcript, sources }`（透传后三者供下一步使用）。
   - execute：有 `resumeData.outline` 则直接返回（不重复生成）；否则 `generator.generateOutline(...)` 后 `return await suspend({ outline })`。
   - 大纲格式约定：首行 H1 为文章标题，其后 H2 章节 + 要点列表。
3. `generate-document`
   - resumeSchema `{ document: string }`；suspendSchema `{ document, title }`；输出 `{ document, title }`。
   - title 取大纲首个 H1（缺失时回退 threadTitle）。
   - execute：有 `resumeData.document` 则返回，title 重新从编辑后正文首个 H1 解析（回退原 title）；否则 `generator.generateDocument(...)` 后 `suspend({ document, title })`。
4. `save-document`
   - 输入 `{ document, title }`；`mkdirSync(docsDir, { recursive: true })` 后写文件。
   - 文件名：标题 slug（保留中日韩文字，去除路径分隔符与控制字符，截断 80 字符，空则 `knowledge-doc`）+ `.md`；重名依次追加 `-2`、`-3`。
   - 输出 `{ filePath（绝对路径）, fileName, savedAt }`。

### 生成器 `src/mastra/workflows/knowledge-doc-generator.ts`

```ts
type KnowledgeDocGenerator = {
  generateOutline(input: { threadTitle; transcript; sources }): Promise<string>
  generateDocument(input: { transcript; sources; outline }): Promise<string>
}
```

实现：无 memory、无 tools 的轻量 Agent（复用 `createModelFromEnvironment` 的 model），`agent.generate()` 取文本。提示词要求：输出纯 markdown；语言与会话一致；大纲为 H1 标题 + H2 章节要点；正文忠实于会话内容与引用来源，保留来源 URL，不虚构。测试注入 fake generator。

### 服务 `src/server/knowledge-doc-service.ts`

依赖 `{ getMemory, getWorkflow }`。运行 DTO：

```ts
type KnowledgeDocRun = {
  runId: string
  threadId: string
  status: 'running' | 'suspended' | 'success' | 'failed'
  stage: 'outline' | 'document' | 'saved' | null
  outline: string | null
  document: string | null
  title: string | null
  draft: string | null
  result: { filePath: string; fileName: string } | null
  error: string | null
}
```

- `start(resourceId, threadId)`：归属校验 → `createRun({ resourceId })` → `startAsync({ inputData })`（不阻塞 HTTP）→ 返回 `{ runId }`。
- `get(resourceId, runId)`：`getWorkflowRunById`，校验 `run.resourceId`；用 `createWorkflowStateReader` 读 suspended step 与 payload 映射 DTO；stage 推导：挂起时取挂起步（outline/document），success → `saved`，running 时按进度推导（generate-outline 已有输出 → `document`，否则 `outline`），failed → null；draft 仅当挂起中且 thread metadata 的 `knowledgeDocDraft.runId === runId` 时返回。
- `list(resourceId, threadId)`：归属校验 → `listWorkflowRuns({ resourceId })`，按 snapshot inputData.threadId 过滤（该过滤为 best-effort，服务侧必须复核），按创建时间倒序返回 DTO 摘要。
- `resume(resourceId, runId, payload)`：run 必须处于 suspended，否则 409；payload 必须恰好提供与挂起步匹配的一个字段（outline 阶段收 `{ outline }`，document 阶段收 `{ document }`，多传/错传 400，zod `min(1).max(200_000)`）；`createRun({ runId })` 后 fire-and-forget `run.resume({ resumeData })`（正文生成耗时，不阻塞 HTTP；失败落入 snapshot status），立即返回 202；同时清空 thread metadata 中的草稿。
- `saveDraft(resourceId, runId, content)`：run 归属 + suspended 校验；`memory.updateThread` 合并 metadata `knowledgeDocDraft: { runId, content }`（保留 titleSource 等既有键）；content 上限 200_000 字符。

### 路由 `src/server/knowledge-doc-routes.ts`

沿用 conversation-routes 的 zod + 错误映射模式：

- `POST /knowledge-docs/runs` `{ resourceId, threadId }` → 201 `{ runId }`
- `GET /knowledge-docs/runs?resourceId&threadId` → `{ runs: KnowledgeDocRun[] }`
- `GET /knowledge-docs/runs/:runId?resourceId` → `{ run: KnowledgeDocRun }`
- `POST /knowledge-docs/runs/:runId/resume` `{ resourceId, outline? , document? }` → 202 `{ runId }`
- `PATCH /knowledge-docs/runs/:runId/draft` `{ resourceId, content }` → 204

错误：校验 400、归属/不存在 404、状态冲突 409、其余 500。

### 注册与配置

- `mastra/index.ts`：`workflows: { knowledgeDoc }` + `apiRoutes` 追加 knowledge-doc 路由。
- 保存目录：`KNOWLEDGE_DOCS_DIR` 环境变量，默认 `./data/knowledge-docs`；相对路径用现有 `findProjectRoot()` 解析为绝对路径。`.env.example` 增加该项。

## 前端设计（apps/web）

### API 客户端 `lib/knowledge-doc-api.ts`

导出 api.ts 的 `request` 助手供复用；新增 `startKnowledgeDocRun / listKnowledgeDocRuns / getKnowledgeDocRun / resumeKnowledgeDocRun / saveKnowledgeDocDraft` 与 `KnowledgeDocRun` 类型。

### milkdown 编辑器 `components/knowledge-doc/markdown-editor.tsx`

- 新依赖 `@milkdown/crepe`；封装 Crepe：mount 时 `new Crepe({ root, defaultValue })` + `create()`，卸载 `destroy()`；`onMarkdownChange` 回调上抛内容（若该 API 不存在则用 plugin-listener 兜底，实现时以包内类型为准）。
- 引入 crepe 通用样式与 frame 主题样式；暗色模式跟随 next-themes（frame-dark 主题或 CSS 变量覆盖，实现时择一）。
- 内容切换（阶段/run 变化）通过 key 重挂载，避免 ProseMirror 状态串扰。
- jsdom 测试中 mock 本组件。

### 右侧栏 `components/chat/knowledge-doc-panel.tsx`

Props `{ resourceId, threadId, onClose }`。内部 hook `useKnowledgeDocRun`：

- 挂载/切换会话：`listKnowledgeDocRuns` 取最新 run 载入；无 run 显示空态（说明 + "开始生成"按钮）。
- `status === 'running'` 时每 1.5s 轮询 `getKnowledgeDocRun`；挂起/完成/失败即停；卸载与会话切换清理定时器与过期响应（active 标志模式）。
- running 超过 120s 视为可能中断，展示提示与"重试"（发起新 run）。

阶段 UI：

| 状态 | 展示 | 操作 |
|---|---|---|
| 无 run | 空态说明 | 开始生成 |
| running(outline) | 忙碌态"正在生成大纲…" | — |
| suspended(outline) | milkdown 载入 `draft ?? outline` | 确认大纲并生成文档 |
| running(document) | 忙碌态"正在生成文档…" | — |
| suspended(document) | milkdown 载入 `draft ?? document` | 保存为 Markdown |
| success | 只读展示保存路径 | 重新生成（新 run） |
| failed | 错误信息 | 重试（新 run） |

编辑与草稿：编辑器 onChange 更新本地内容并防抖 800ms `saveKnowledgeDocDraft`；点击确认动作先 flush 草稿再 resume（resume 载荷为编辑器当前内容）；resume 后进入 running 轮询。头部含标题"知识文档"、阶段徽标、关闭按钮。

### slash 命令入口

- `thread.aui.tsx` 的 Composer 外层包 `ComposerPrimitive.TriggerPopoverRoot`，内部声明：

```tsx
<ComposerPrimitive.TriggerPopover char="/" adapter={knowledgeDocSlashAdapter}>
  <ComposerPrimitive.TriggerPopover.Action
    onExecute={() => onKnowledgeDocCommand?.()}
    removeOnExecute
  />
  {/* Categories/Items 渲染单个命令项 */}
</ComposerPrimitive.TriggerPopover>
```

- adapter 为静态 `TriggerAdapter`，单分类单项：`生成知识文档`（描述：从当前会话生成 markdown 知识文档）。
- 回调链路：`ConversationWorkspace` → `AssistantProps.onKnowledgeDocCommand` → Assistant → Thread → Composer。命令执行：打开右侧栏；若当前会话无活跃 run（活跃 = 最新 run 状态为 running 或 suspended）则自动发起新 run，有则恢复到既有进度；最新 run 为 success/failed 时视为无活跃 run。

### 工作区集成 `conversation-workspace.tsx`

- 新增 `knowledgeDocOpen` 状态；main 右侧条件渲染 `KnowledgeDocPanel`（宽约 480px，可关闭，flex 布局不挤压聊天最小宽度）。
- 切换会话：面板保持打开，按新 threadId 重新载入 run。
- 删除当前会话时关闭面板。

## 错误处理与边界

- 空会话：extract 步失败，面板显示可读错误。
- 并发 run：始终使用最新 run；"重新生成"创建新 run，旧挂起 run 留存 storage 不影响 UI。
- 跨端同时编辑草稿：last-write-wins，不做合并（非目标）。
- 服务重启：snapshot 持久化于 libsql，挂起 run 可恢复；中断的 running run 由前端 120s 超时兜底。
- resume 载荷与草稿均有长度上限；文件名 slug 净化防路径穿越。
- 生成期间聊天不受影响（工作流独立于 chat route）。

## 测试策略（TDD）

- agent：
  - workflow 集成测试（fake generator + 内存 memory）：start → suspended(outline) → resume → suspended(document) → resume → success 全链路；空会话失败；resume 不重复生成。
  - save 步：临时目录写文件、slug 净化、重名递增。
  - service/route：归属校验、状态冲突 409、草稿合并与按 runId 失效、list 过滤复核。
- web：
  - api 客户端（mock fetch）。
  - panel 状态机（mock api + mock 编辑器）：各阶段渲染、轮询启停、草稿防抖与 flush、确认 resume 载荷、切换会话重载。
  - slash 命令触发与回调、workspace 集成（打开/关闭/删除会话联动）。
- 验收：两 app `test`、`typecheck` 通过，web `lint` 通过。

## 决策记录（实现者无需再决策）

1. 引用资料 = 会话内 web-search/web-fetch 结果与来源 URL（用户确认）。
2. 方案 A：Mastra Workflow suspend/resume（用户确认，理由：上云、跨端）。
3. 入口 = slash 命令，无显式按钮（用户纠正）。
4. 编辑器用 `@milkdown/crepe`（milkdown 官方 WYSIWYG），非 kit 自组装。
5. 生成不流式进编辑器；忙碌态 + 整篇载入。
6. 异步启动/恢复（startAsync、fire-and-forget resume）+ 前端 1.5s 轮询，不用 SSE。
7. 草稿存 thread metadata（`knowledgeDocDraft`），随 resume 清空；跨端可恢复编辑中内容。
8. 保存目录 `KNOWLEDGE_DOCS_DIR`，默认 `./data/knowledge-docs`（项目根相对）。
9. 标题取大纲首个 H1；保存时文件名取正文首个 H1 的 slug。
10. 每会话 UI 只跟踪最新 run；重新生成 = 新 run。

## 留给实现者

- Crepe 样式/暗色主题的具体引入方式、`onMarkdownChange` 的确切 API 以包内类型为准。
- TriggerPopover Categories/Items 的具体渲染样式对齐现有 assistant-ui 风格。
- UIMessage 工具 part 的精确字段形态以 `renderable-messages.ts` 与运行时数据为准。