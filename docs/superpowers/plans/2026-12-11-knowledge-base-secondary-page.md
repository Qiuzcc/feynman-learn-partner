# 知识库二级页 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task（用户规则：默认 Inline Execution，不用 worktree、不用 subagent-driven）。Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现数据库驱动的知识库列表与 Milkdown 所见即所得编辑页，并把生成工作流从 Markdown 文件落盘改为数据库落库。

**Architecture:** `@libsql/client` 通过现有 `MASTRA_STORAGE_URL` 操作自定义 `knowledge_documents` 表；工作流保存步骤调用幂等仓库方法；Hono 路由提供列表、打开、更新、收藏与删除；Next.js 使用 Hash Router 的 `/knowledge` 与 `/knowledge/:documentId` 两个页面。

**Tech Stack:** Mastra Workflow、@libsql/client 0.18、Hono + zod、Next.js 16 + react-router、@milkdown/crepe、vitest + Testing Library。

**Spec:** `docs/superpowers/specs/2026-12-11-knowledge-base-secondary-page-design.md`

## Global Constraints

- 数据库唯一数据源；不读取外部 Markdown 文件，不迁移历史文件。
- 表名 `knowledge_documents`；文档 `id` 等于工作流 `runId`；`run_id` 唯一。
- 时间字段统一存 ISO 字符串；列表按 ISO 字符串倒序。
- 内容长度 `1..200_000`；搜索词 trim 后最长 100；`tab=recent|favorites`；`sort=recent|created`。
- 所有文档读写必须带 `resourceId` 归属条件；不新增登录或鉴权层，沿用现有客户端 resourceId 标识。
- `recent` Tab 表示全部文档；`sort` 在当前 Tab 集合内排序。
- 历史只有文件路径的 run 映射为 `result: null`，不显示知识库入口。
- 未保存拦截仅覆盖页面内返回按钮；浏览器后退、刷新和外部导航不拦截。
- 错误沿用 400/404/409/500 约定。
- 编辑器默认只读；无 diff 时“更新”禁用；有未保存 diff 返回时必须拦截。
- 知识库编辑页以 `minimal` 模式关闭 Milkdown 自带 Toolbar 与 BlockEdit；对话侧栏保持默认。
- 每个任务结束提交一次；命令均在仓库根执行。
- 验证命令：agent `pnpm --filter agent test` / `pnpm --filter agent typecheck`；web `pnpm --filter web test` / `pnpm --filter web typecheck` / `pnpm --filter web lint`。

## Review Focus

1. 相同 `runId` 重试保存只能产生一条文档，且不覆盖用户后续编辑（Task 1/2）。
2. 搜索词包含 `%`、`_`、引号时按字面搜索且不产生 SQL 注入（Task 1/3）。
3. 他人 `resourceId` 访问、更新、收藏、删除文档均返回 404（Task 1/3）。
4. 编辑后删除 H1 或改成新 H1，标题分别保留旧值或同步为新值（Task 3）。
5. 搜索/切换文档时迟到响应不得覆盖新状态；未保存返回三种选择行为正确（Task 7/8）。

---

### Task 1: LibSQL 知识文档仓库与建表

**Files:**
- Create: `apps/agent/src/server/knowledge-document-repository.ts`
- Create: `apps/agent/src/server/knowledge-document-repository.test.ts`
- Modify: `apps/agent/package.json`
- Modify: `pnpm-lock.yaml`

**Interfaces:**
- Consumes: `createClient` / `Client`（`@libsql/client`）。
- Produces:
  - `export type KnowledgeDocumentSummary = { id: string; title: string; favorite: boolean; createdAt: string; updatedAt: string; lastAccessedAt: string }`
  - `export type KnowledgeDocumentDetail = KnowledgeDocumentSummary & { content: string }`
  - `export type ListKnowledgeDocumentsOptions = { tab: 'recent' | 'favorites'; query: string; sort: 'recent' | 'created' }`
  - `export class KnowledgeDocumentRepository`
  - `constructor(url: string)`
  - `init(): Promise<void>`
  - `saveGeneratedDocument(input: { runId: string; resourceId: string; threadId: string; title: string; content: string }): Promise<{ documentId: string; savedAt: string }>`
  - `list(resourceId: string, options: ListKnowledgeDocumentsOptions): Promise<KnowledgeDocumentSummary[]>`
  - `get(resourceId: string, documentId: string): Promise<KnowledgeDocumentDetail | null>`
  - `visit(resourceId: string, documentId: string): Promise<KnowledgeDocumentDetail | null>`
  - `update(resourceId: string, documentId: string, input: { title: string; content: string }): Promise<KnowledgeDocumentDetail | null>`
  - `setFavorite(resourceId: string, documentId: string, favorite: boolean): Promise<KnowledgeDocumentDetail | null>`
  - `delete(resourceId: string, documentId: string): Promise<boolean>`
  - `close(): void`

- [ ] **Step 1: 添加直接依赖**

Run: `pnpm --filter agent add @libsql/client@^0.18.0`
Expected: `package.json` 与 `pnpm-lock.yaml` 更新，现有传递版本 0.18.0 保持兼容。

- [ ] **Step 2: 写失败测试**

使用临时目录数据库文件，覆盖：
- 连续调用 `init()` 两次不报错，表与索引存在。
- `saveGeneratedDocument` 写入完整字段；相同 `runId` 再调用返回相同 `documentId`，查询只有一行且正文不被覆盖。
- `list` 支持最近/收藏、字面搜索（`%`、`_`、引号）、两种排序；`recent` 返回全部文档，`favorites` 先过滤再排序。
- `get/visit/update/setFavorite/delete` 对正确 `resourceId` 成功，对错误 `resourceId` 返回 null/false。
- `visit` 更新 `lastAccessedAt`；`update` 更新 `title/content/updatedAt`。

- [ ] **Step 3: 运行确认失败**

Run: `pnpm --filter agent test knowledge-document-repository`
Expected: FAIL（模块不存在）。

- [ ] **Step 4: 实现仓库**

- 构造函数保存 `createClient({ url })`，用缓存 Promise 保证 `init()` 幂等。
- 建表 SQL 使用 `CREATE TABLE IF NOT EXISTS`，索引使用 `CREATE INDEX IF NOT EXISTS`。
- 保存使用 `INSERT ... ON CONFLICT(run_id) DO NOTHING`，随后按 `run_id + resource_id` 查询并返回。
- 列表 SQL 仅允许白名单 `tab/sort`；搜索用参数化 `instr(lower(title), lower(?))` 与 `instr(lower(content), lower(?))`。
- 所有单文档 SQL 带 `id = ? AND resource_id = ?`。
- 行映射统一把 `favorite` 数字转 boolean，时间字段原样返回 ISO 字符串。

- [ ] **Step 5: 运行确认通过**

Run: `pnpm --filter agent test knowledge-document-repository && pnpm --filter agent typecheck`
Expected: PASS。

- [ ] **Step 6: Commit**

```bash
git add apps/agent/package.json pnpm-lock.yaml apps/agent/src/server/knowledge-document-repository.ts apps/agent/src/server/knowledge-document-repository.test.ts
git commit -m "feat(agent): add knowledge document LibSQL repository"
```

---

### Task 2: 工作流保存步骤改为数据库落库

**Files:**
- Modify: `apps/agent/src/mastra/workflows/knowledge-doc.ts`
- Modify: `apps/agent/src/mastra/workflows/knowledge-doc.test.ts`
- Delete: `apps/agent/src/mastra/workflows/knowledge-doc-file.ts`
- Delete: `apps/agent/src/mastra/workflows/knowledge-doc-file.test.ts`

**Interfaces:**
- Consumes: Task 1 仓库方法；`firstHeadingTitle`（现有 transcript 模块）。
- Produces:
  - `export type SaveKnowledgeDocument = (input: { runId: string; resourceId: string; threadId: string; title: string; content: string }) => Promise<{ documentId: string; savedAt: string }>`
  - `createKnowledgeDocWorkflow(opts: { getMemory: () => Promise<ConversationMemory>; generator: KnowledgeDocGenerator; saveDocument: SaveKnowledgeDocument })`
  - 工作流输出 `{ documentId: string; savedAt: string }`

- [ ] **Step 1: 写失败测试**

把现有 fixture 从 `docsDir` 改为 fake `saveDocument`，断言：
- 保存步骤收到当前 `runId`、`resourceId`、`threadId`、解析后的标题和最终正文。
- 工作流成功输出 `{ documentId, savedAt }`，不再出现 `filePath/fileName`。
- fake 保存函数抛错时工作流进入 failed。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter agent test knowledge-doc.test`
Expected: FAIL（工厂签名不匹配）。

- [ ] **Step 3: 实现工作流改造**

- 从 `extractHistory` 输出透传 `resourceId/threadId`。
- `saveDocument` 步骤 `execute({ inputData, runId })` 调用注入的保存函数。
- 更新 input/output schema 与 `KnowledgeDocWorkflowOptions`。
- 删除文件工具与对应测试；不再引用 `docsDir`。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter agent test knowledge-doc.test && pnpm --filter agent typecheck`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add apps/agent/src/mastra/workflows/knowledge-doc.ts apps/agent/src/mastra/workflows/knowledge-doc.test.ts apps/agent/src/mastra/workflows/knowledge-doc-file.ts apps/agent/src/mastra/workflows/knowledge-doc-file.test.ts
git commit -m "refactor(agent): persist knowledge docs in database"
```

---

### Task 3: 知识文档 CRUD 服务与路由

**Files:**
- Create: `apps/agent/src/server/knowledge-document-service.ts`
- Create: `apps/agent/src/server/knowledge-document-service.test.ts`
- Create: `apps/agent/src/server/knowledge-document-routes.ts`
- Create: `apps/agent/src/server/knowledge-document-routes.test.ts`

**Interfaces:**
- Consumes: Task 1 仓库类型与方法；`ConversationNotFoundError`、`ConversationValidationError`；`firstHeadingTitle`。
- Produces:
  - `export class KnowledgeDocumentService`
  - `constructor(repository: KnowledgeDocumentRepository)`
  - `list(resourceId, options): Promise<KnowledgeDocumentSummary[]>`
  - `visit(resourceId, documentId): Promise<KnowledgeDocumentDetail>`
  - `update(resourceId, documentId, content): Promise<KnowledgeDocumentDetail>`
  - `setFavorite(resourceId, documentId, favorite): Promise<KnowledgeDocumentDetail>`
  - `delete(resourceId, documentId): Promise<void>`
  - `export function createKnowledgeDocumentRoutes(repository: KnowledgeDocumentRepository): ApiRoute[]`

- [ ] **Step 1: 写失败测试**

服务测试覆盖：
- 列表参数校验与仓库透传。
- `visit` 不存在或他人文档抛 `ConversationNotFoundError`。
- `update` 空内容/超长内容抛 `ConversationValidationError`。
- 正文 `# 新标题` 更新标题；无 H1 时保留原标题；H1 变更同步。
- 收藏与删除的归属校验。

路由测试覆盖：
- `GET /knowledge-docs` 返回列表；非法 tab/sort/q → 400。
- `POST /knowledge-docs/:id/visit` 返回正文并更新访问时间；他人/不存在 → 404。
- `PATCH /knowledge-docs/:id` 更新并返回正文；空内容 → 400。
- `PATCH /knowledge-docs/:id/favorite` 更新收藏。
- `DELETE /knowledge-docs/:id?resourceId=...` 成功 204，重复删除/他人 → 404。
- 非法 JSON → 400。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter agent test knowledge-document-service knowledge-document-routes`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现服务**

- `list` trim query，校验 enum，调用仓库。
- `visit/update/setFavorite/delete` 将 null/false 映射为 404。
- `update` 读取旧文档，`firstHeadingTitle(content) ?? old.title`，调用仓库更新。
- 内容字符数使用 `Array.from(content).length`，与现有知识文档限制一致。

- [ ] **Step 4: 实现路由**

沿用 `knowledge-doc-routes.ts` 的 `parseWith/parseJson/errorResponse/handle` 模式；路径参数 `documentId` 非空，body/query 使用 zod schema。

- [ ] **Step 5: 运行确认通过**

Run: `pnpm --filter agent test knowledge-document-service knowledge-document-routes && pnpm --filter agent typecheck`
Expected: PASS。

- [ ] **Step 6: Commit**

```bash
git add apps/agent/src/server/knowledge-document-service.ts apps/agent/src/server/knowledge-document-service.test.ts apps/agent/src/server/knowledge-document-routes.ts apps/agent/src/server/knowledge-document-routes.test.ts
git commit -m "feat(agent): add knowledge document CRUD API"
```

---

### Task 4: 注册仓库与路由，清理文件落盘链路

**Files:**
- Modify: `apps/agent/src/mastra/index.ts`
- Modify: `apps/agent/src/mastra/index.test.ts`
- Modify: `apps/agent/src/server/knowledge-doc-service.ts`
- Modify: `apps/agent/src/server/knowledge-doc-service.test.ts`
- Modify: `apps/agent/src/server/knowledge-doc-routes.ts`
- Modify: `apps/agent/src/server/knowledge-doc-routes.test.ts`
- Delete: `apps/agent/src/server/file-reveal.ts`
- Modify: `.env.example`

**Interfaces:**
- Consumes: Task 1/2/3 全部导出。
- Produces: `export const knowledgeDocumentRepository: KnowledgeDocumentRepository`；`KnowledgeDocRun.result: { documentId: string } | null`。

- [ ] **Step 1: 写失败测试**

- `index.test.ts` 断言注册 `/knowledge-docs`、`/knowledge-docs/:documentId`、`/knowledge-docs/:documentId/visit`、`/knowledge-docs/:documentId/favorite`。
- `knowledge-doc-service.test.ts` 断言成功 run 的 `result` 为 `{ documentId }`；历史 result 仅含 `filePath/fileName` 时映射为 `null`。
- `knowledge-doc-routes.test.ts` 删除 `/reveal` 用例。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter agent test index.test knowledge-doc-service knowledge-doc-routes`
Expected: FAIL。

- [ ] **Step 3: 实现注册与 DTO 清理**

- `index.ts` 用 `resolveStorageUrl(...)` 创建仓库，注入工作流 `saveDocument`，注册 CRUD 路由。
- 移除 `resolveKnowledgeDocsDir`、`revealInFileManager`、`revealPath` 依赖。
- `KnowledgeDocService` 删除 `reveal()`，`toRun` 从 `state.result.documentId` 映射结果。
- 删除 `/knowledge-docs/runs/:runId/reveal` 路由与 `file-reveal.ts`。
- `.env.example` 删除 `KNOWLEDGE_DOCS_DIR`。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter agent test && pnpm --filter agent typecheck`
Expected: 全部 PASS。

- [ ] **Step 5: Commit**

```bash
git add apps/agent/src/mastra/index.ts apps/agent/src/mastra/index.test.ts apps/agent/src/server/knowledge-doc-service.ts apps/agent/src/server/knowledge-doc-service.test.ts apps/agent/src/server/knowledge-doc-routes.ts apps/agent/src/server/knowledge-doc-routes.test.ts apps/agent/src/server/file-reveal.ts .env.example
git commit -m "feat(agent): register knowledge document storage and API"
```

---

### Task 5: Web 知识文档 API 客户端

**Files:**
- Create: `apps/web/lib/knowledge-base-api.ts`
- Create: `apps/web/lib/knowledge-base-api.test.ts`

**Interfaces:**
- Consumes: `request`（现有 `lib/api.ts`）。
- Produces:
  - `export type KnowledgeDocumentSummary`
  - `export type KnowledgeDocumentDetail`
  - `export type KnowledgeDocumentListOptions = { tab: 'recent' | 'favorites'; query: string; sort: 'recent' | 'created' }`
  - `listKnowledgeDocuments(resourceId, options, fetchImpl?)`
  - `visitKnowledgeDocument(resourceId, documentId, fetchImpl?)`
  - `updateKnowledgeDocument(resourceId, documentId, content, fetchImpl?)`
  - `setKnowledgeDocumentFavorite(resourceId, documentId, favorite, fetchImpl?)`
  - `deleteKnowledgeDocument(resourceId, documentId, fetchImpl?)`

- [ ] **Step 1: 写失败测试**

mock fetch 断言：
- 列表 query 正确编码，返回 `documents`。
- visit 使用 POST，body 含 `resourceId`，返回 `document`。
- update 使用 PATCH，body 含 `resourceId/content`。
- favorite 使用 PATCH，body 含 boolean。
- delete 使用 DELETE query，204 返回 undefined。
- 非 2xx 抛现有 `ConversationApiError`。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter web test knowledge-base-api`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现 API 客户端**

使用 `URLSearchParams` 编码 query；路径段使用 `encodeURIComponent`；所有函数透传 `fetchImpl` 供测试注入。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter web test knowledge-base-api && pnpm --filter web typecheck`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/knowledge-base-api.ts apps/web/lib/knowledge-base-api.test.ts
git commit -m "feat(web): add knowledge document API client"
```

---

### Task 6: Milkdown 只读与极简模式

**Files:**
- Modify: `apps/web/components/knowledge-doc/markdown-editor.tsx`
- Modify: `apps/web/components/knowledge-doc/markdown-editor.test.tsx`

**Interfaces:**
- Consumes: 现有 `Crepe`。
- Produces: `MarkdownEditorProps = { defaultValue: string; onChange: (markdown: string) => void; readOnly?: boolean; minimal?: boolean }`。

- [ ] **Step 1: 写失败测试**

扩展 Crepe mock，增加静态 `Feature` 与 `setReadonly` 计数，断言：
- 默认创建不修改 Crepe features，保持对话侧栏行为。
- `minimal=true` 时 `features[Crepe.Feature.Toolbar] === false`。
- `minimal=true` 时 `features[Crepe.Feature.BlockEdit] === false`。
- `readOnly=true` 创建后调用 `setReadonly(true)`。
- rerender 改变 `readOnly` 时再次调用 `setReadonly`，不重建编辑器。
- 现有 onChange/destroy 测试继续通过。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter web test markdown-editor`
Expected: FAIL（缺少 readonly 行为）。

- [ ] **Step 3: 实现**

- 用 `useRef<Crepe | null>` 保存实例。
- 创建时仅当 `minimal` 为 true 才关闭 Toolbar/BlockEdit，`create()` 后按当前 `readOnly` 调用 `setReadonly`。
- 单独 effect 同步 `readOnly` 变化。
- 卸载时 destroy 并清空 ref。

- [ ] **Step 4: 运行确认通过**

Run: `pnpm --filter web test markdown-editor && pnpm --filter web typecheck`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add apps/web/components/knowledge-doc/markdown-editor.tsx apps/web/components/knowledge-doc/markdown-editor.test.tsx
git commit -m "feat(web): support readonly minimal Milkdown editor"
```

---

### Task 7: 知识库列表路由与交互

**Files:**
- Create: `apps/web/components/app/knowledge-route.tsx`
- Create: `apps/web/components/app/knowledge-route.test.tsx`
- Create: `apps/web/components/knowledge/document-list.tsx`
- Create: `apps/web/components/knowledge/document-list.test.tsx`
- Create: `apps/web/components/knowledge/confirm-dialog.tsx`
- Create: `apps/web/components/knowledge/confirm-dialog.test.tsx`
- Modify: `apps/web/components/app/app-shell.tsx`
- Modify: `apps/web/components/app/app-shell.test.tsx`
- Modify: `apps/web/components/app/placeholders.test.tsx`
- Delete: `apps/web/components/app/knowledge-placeholder.tsx`

**Interfaces:**
- Consumes: `useConversations().resourceId`；Task 5 API；`useNavigate`。
- Produces:
  - `KnowledgeRouteProps = { sidebarCollapsed: boolean; onToggleSidebar: () => void }`
  - `export function KnowledgeRoute(props: KnowledgeRouteProps)`
  - `DocumentList` 接收 `documents/tab/query/sort/loading/error` 与回调。
  - `ConfirmDialog` 接收 `open/title/description/confirmLabel/onConfirm/onCancel`。

- [ ] **Step 1: 写失败测试**

列表测试：
- 默认渲染“最近/收藏”、搜索框、表头与行尾收藏/删除按钮。
- 切换 Tab 调用 API；`recent` 不附加收藏过滤，`favorites` 传 `tab=favorites`；搜索输入 250ms 防抖后调用 API；排序切换正确。
- 收藏成功更新行；删除先弹确认，取消不请求，确认调用 DELETE 并移除行。
- 加载、空结果、错误状态可见。
- 迟到请求不覆盖新搜索词结果。

路由测试：
- `/knowledge` 渲染列表，不再渲染占位文案。
- 侧边栏折叠时仍可展开。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter web test knowledge-route document-list confirm-dialog app-shell placeholders`
Expected: FAIL。

- [ ] **Step 3: 实现列表页**

- `KnowledgeRoute` 从 `ConversationsProvider` 取 `resourceId`，管理 tab/query/sort/loading/error/documents。
- `useEffect` 中设置 active 标志，过期响应直接返回。
- 搜索防抖 250ms；Tab/sort 变化立即请求。
- 表头仅标题、创建时间、最近访问；标题前无 icon，标题后无收藏 icon。
- 行尾收藏与删除按钮 stopPropagation。
- 复用 `ChatHeader` 或等价页头保留侧边栏开关。

- [ ] **Step 4: 接入路由**

`AppShell` 将 `/knowledge` 指向 `KnowledgeRoute`；删除占位组件与测试。

- [ ] **Step 5: 运行确认通过**

Run: `pnpm --filter web test knowledge-route document-list confirm-dialog app-shell placeholders && pnpm --filter web typecheck`
Expected: PASS。

- [ ] **Step 6: Commit**

```bash
git add apps/web/components/app/knowledge-route.tsx apps/web/components/app/knowledge-route.test.tsx apps/web/components/knowledge/document-list.tsx apps/web/components/knowledge/document-list.test.tsx apps/web/components/knowledge/confirm-dialog.tsx apps/web/components/knowledge/confirm-dialog.test.tsx apps/web/components/app/app-shell.tsx apps/web/components/app/app-shell.test.tsx apps/web/components/app/placeholders.test.tsx apps/web/components/app/knowledge-placeholder.tsx
git commit -m "feat(web): implement knowledge document list page"
```

---

### Task 8: Milkdown 文档编辑路由与未保存拦截

**Files:**
- Create: `apps/web/components/app/knowledge-document-route.tsx`
- Create: `apps/web/components/app/knowledge-document-route.test.tsx`
- Create: `apps/web/components/knowledge/document-editor.tsx`
- Create: `apps/web/components/knowledge/document-editor.test.tsx`
- Modify: `apps/web/components/app/app-shell.tsx`
- Modify: `apps/web/components/app/app-shell.test.tsx`

**Interfaces:**
- Consumes: Task 5 API、Task 6 `MarkdownEditor`、Task 7 `ConfirmDialog`、`useParams/useNavigate`。
- Produces:
  - `KnowledgeDocumentRouteProps = { sidebarCollapsed: boolean; onToggleSidebar: () => void }`
  - `export function KnowledgeDocumentRoute(props: KnowledgeDocumentRouteProps)`
  - `DocumentEditor` 接收 `document/isEditing/dirty/saving/error` 与 `onEdit/onChange/onUpdate/onBack`。

- [ ] **Step 1: 写失败测试**

编辑器测试：
- 默认只读，右上角按钮文案“编辑”。
- 点击编辑后进入编辑态，按钮文案“更新”且无 diff 时禁用。
- 内容变化后 dirty，按钮可点击；恢复原文后重新禁用。
- 更新成功调用 PATCH，回到只读态。
- 有 dirty 返回时弹窗；继续编辑保留内容，放弃返回不保存，保存并返回先 PATCH 再 navigate；浏览器后退不触发该弹窗。
- 更新失败显示错误且不返回。

路由测试：
- `/knowledge/:documentId` 挂载调用 visit，加载文档后渲染 Milkdown。
- 不存在/他人文档显示错误与返回按钮。
- 刷新路由仍能按 ID 加载。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter web test knowledge-document-route document-editor app-shell`
Expected: FAIL。

- [ ] **Step 3: 实现编辑器**

- 挂载调用 `visitKnowledgeDocument`，保存 `document` 与 `draft`。
- `dirty = draft !== document.content`。
- `MarkdownEditor` 使用 `key={document.id}`，`readOnly={!isEditing}`，`minimal`。
- 更新成功后用返回的 detail 同步 document/draft，退出编辑态。
- 返回拦截使用 Task 7 的 ConfirmDialog，三个按钮分别对应继续、放弃、保存并返回。

- [ ] **Step 4: 接入路由**

`AppShell` 添加 `/knowledge/:documentId`；保持 `/knowledge` 列表路由不变。

- [ ] **Step 5: 运行确认通过**

Run: `pnpm --filter web test knowledge-document-route document-editor app-shell && pnpm --filter web typecheck`
Expected: PASS。

- [ ] **Step 6: Commit**

```bash
git add apps/web/components/app/knowledge-document-route.tsx apps/web/components/app/knowledge-document-route.test.tsx apps/web/components/knowledge/document-editor.tsx apps/web/components/knowledge/document-editor.test.tsx apps/web/components/app/app-shell.tsx apps/web/components/app/app-shell.test.tsx
git commit -m "feat(web): implement knowledge document editor page"
```

---

### Task 9: 对话区成功入口迁移与全量回归

**Files:**
- Modify: `apps/web/lib/knowledge-doc-api.ts`
- Modify: `apps/web/lib/knowledge-doc-api.test.ts`
- Modify: `apps/web/components/chat/use-knowledge-doc-run.ts`
- Modify: `apps/web/components/chat/use-knowledge-doc-run.test.ts`
- Modify: `apps/web/components/chat/knowledge-doc-context.tsx`
- Modify: `apps/web/components/chat/knowledge-doc-context.test.tsx`
- Modify: `apps/web/components/chat/knowledge-doc-panel.tsx`
- Modify: `apps/web/components/chat/knowledge-doc-panel.test.tsx`
- Modify: `apps/web/components/chat/knowledge-doc-exchange.tsx`
- Modify: `apps/web/components/chat/knowledge-doc-exchange.test.tsx`
- Modify: `apps/web/app/assistant.test.tsx`
- Modify: `apps/web/app/assistant.slash.test.tsx`

**Interfaces:**
- Consumes: Task 4 `KnowledgeDocRun.result.documentId`。
- Produces: 成功卡片与面板中的知识库链接；不再有 reveal API/context 方法。

- [ ] **Step 1: 写失败测试**

- API 测试删除 `revealKnowledgeDocRun` 用例。
- 面板/卡片测试将 fixture 改为 `result: { documentId: 'doc-1' }`，断言渲染 `/knowledge/doc-1` 链接；`result: null` 时不渲染入口。
- context/hook 测试移除 reveal mock 与调用断言。

- [ ] **Step 2: 运行确认失败**

Run: `pnpm --filter web test knowledge-doc-api use-knowledge-doc-run knowledge-doc-context knowledge-doc-panel knowledge-doc-exchange assistant.slash assistant.test`
Expected: FAIL。

- [ ] **Step 3: 实现迁移**

- `KnowledgeDocRun.result` 类型改为 `{ documentId: string }`。
- 删除 `revealKnowledgeDocRun`、hook 的 `reveal`、context 的 `reveal`。
- `KnowledgeDocPanel` 成功态显示“在知识库中打开”链接。
- `knowledge-doc-exchange` 用 `Link to={`/knowledge/${run.result.documentId}`}` 替换 `PathChip`，删除路径复制与访达按钮。
- 清理 `FolderOpenIcon`、`PathChip` 与无用 state/import。

- [ ] **Step 4: 运行全量回归**

Run:
```bash
pnpm --filter agent test && pnpm --filter agent typecheck
pnpm --filter web test && pnpm --filter web typecheck && pnpm --filter web lint
```
Expected: 全部 PASS。

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/knowledge-doc-api.ts apps/web/lib/knowledge-doc-api.test.ts apps/web/components/chat/use-knowledge-doc-run.ts apps/web/components/chat/use-knowledge-doc-run.test.ts apps/web/components/chat/knowledge-doc-context.tsx apps/web/components/chat/knowledge-doc-context.test.tsx apps/web/components/chat/knowledge-doc-panel.tsx apps/web/components/chat/knowledge-doc-panel.test.tsx apps/web/components/chat/knowledge-doc-exchange.tsx apps/web/components/chat/knowledge-doc-exchange.test.tsx apps/web/app/assistant.test.tsx apps/web/app/assistant.slash.test.tsx
git commit -m "feat(web): link generated knowledge docs to database pages"
```
