# 知识库二级页设计

日期：2026-12-11
状态：已确认（原型已确认）

## 意图

把当前只有占位的知识库页面实现为可用的文档管理二级页：用户进入知识库后看到简洁的文档列表，支持最近/收藏、搜索、排序与删除；点击文档后进入 Milkdown 所见即所得页面，默认只读，点击“编辑”后修改，出现 diff 后可“更新”。有未保存修改时返回列表需要二次确认。

文档列表与正文的唯一数据源是 LibSQL 数据库。知识文档生成工作流在保存步骤直接写数据库，不再以外部 Markdown 文件作为列表来源。

## 已确认原型

- 列表：最近 / 收藏两个 Tab，标题、创建时间、最近访问四列；行尾为收藏与删除图标。
- 搜索：顶部搜索框，输入后展示结果数量，可清空。
- 删除：点击删除图标弹出二级确认弹窗。
- 编辑器：Milkdown 渲染内容，标题属于正文；顶部只有返回按钮和状态按钮。
- 编辑状态：默认只读，按钮为“编辑”；编辑中按钮为“更新”，无 diff 时置灰；有 diff 时可点击。
- 未保存拦截：返回时提供“继续编辑 / 放弃更改 / 保存并返回”。

## 方案选择

1. **目录树 + 文档列表 + 阅读器**：层级表达强，但占宽度且当前文档量不需要目录树，未采用。
2. **文档列表 + 编辑器**：与截图一致，查找和编辑路径最短，采用。
3. **知识库工作台**：统计和目录卡片信息重复，增加维护成本，未采用。

## 目标

- 生成工作流成功后将文档写入数据库，重复执行保存步骤不产生重复文档。
- 列表接口支持 `recent` / `favorites`、标题与正文搜索、创建时间/最近访问排序。
- 文档详情支持打开、更新、收藏和删除，所有写操作按 `resourceId` 隔离。
- 前端路由为 `#/knowledge` 与 `#/knowledge/:documentId`，刷新和后退可用。
- Milkdown 页面默认只读，编辑、更新、diff 判断和未保存拦截符合原型。
- 对话区生成成功卡片提供“在知识库中打开”入口，不再展示文件路径。

## 非目标

- 不导入历史 Markdown 文件；旧文件保留在磁盘但不出现在知识库列表。
- 不做目录树、标签、作者列、文档分享、导出或批量操作。
- 不做多人协作、冲突合并或版本历史；更新为 last-write-wins。
- 不改变现有会话生成工作流的大纲/正文确认流程。
- 不做移动端独立布局，仅保证现有桌面布局可用。
- 不新增登录或鉴权层；沿用现有客户端 `resourceId` 标识与归属校验。
- 未保存拦截仅覆盖页面内“返回列表”按钮；浏览器后退、刷新和外部导航不拦截。

## 数据模型

表名：`knowledge_documents`

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | TEXT PRIMARY KEY | 文档 ID，直接使用工作流 `runId`，保证保存步骤幂等 |
| `resource_id` | TEXT NOT NULL | 归属用户，沿用现有 resourceId |
| `thread_id` | TEXT NOT NULL | 来源会话 |
| `run_id` | TEXT NOT NULL UNIQUE | 来源工作流运行 |
| `title` | TEXT NOT NULL | 首个 H1；更新时优先取正文首个 H1，缺失则保留原标题 |
| `content` | TEXT NOT NULL | Markdown 正文 |
| `favorite` | INTEGER NOT NULL DEFAULT 0 | 0/1 |
| `created_at` | TEXT NOT NULL | ISO 时间 |
| `updated_at` | TEXT NOT NULL | ISO 时间 |
| `last_accessed_at` | TEXT NOT NULL | ISO 时间 |

索引：

- `(resource_id, last_accessed_at DESC)`
- `(resource_id, favorite, last_accessed_at DESC)`
- `(resource_id, created_at DESC)`

仓库在首次操作前执行 `CREATE TABLE IF NOT EXISTS` 与索引创建，不引入独立迁移框架。

## 后端设计

### 工作流

- `createKnowledgeDocWorkflow` 依赖从 `docsDir` 改为 `saveDocument`。
- `saveDocument` 签名：

```ts
type SaveKnowledgeDocument = (input: {
  runId: string
  resourceId: string
  threadId: string
  title: string
  content: string
}) => Promise<{ documentId: string; savedAt: string }>
```

- `save-document` 步骤从执行上下文取 `runId`，将标题、正文、归属信息交给仓库。
- 工作流输出与 `KnowledgeDocRun.result` 改为 `{ documentId: string }`。
- 历史 run 只有 `filePath/fileName` 时，`result` 映射为 `null`，对话区不显示知识库入口。
- 删除 `knowledge-doc-file.ts`、`KNOWLEDGE_DOCS_DIR` 配置和 `/reveal` 路由。

### 仓库

新增 `KnowledgeDocumentRepository`，直接使用 `@libsql/client` 连接现有 `MASTRA_STORAGE_URL`：

- `init()`
- `saveGeneratedDocument(input)`
- `list(resourceId, options)`
- `get(resourceId, documentId)`
- `visit(resourceId, documentId)`
- `update(resourceId, documentId, { title, content })`
- `setFavorite(resourceId, documentId, favorite)`
- `delete(resourceId, documentId)`
- `close()`

所有读写都带 `resource_id` 条件。搜索使用参数化 `instr(lower(...), lower(?))`，避免 `%` / `_` 被当作通配符。

### 服务与路由

新增 `KnowledgeDocumentService` 负责校验与标题回退，复用现有 400/404 错误类型。

- `GET /knowledge-docs?resourceId&tab&q&sort`
  - `tab=recent` 返回全部文档，`tab=favorites` 仅返回收藏文档。
  - `sort=recent` 按 `lastAccessedAt DESC, createdAt DESC`，`sort=created` 按 `createdAt DESC`；排序在当前 Tab 集合内生效。
  - 返回 `{ documents: KnowledgeDocumentSummary[] }`
- `POST /knowledge-docs/:documentId/visit`
  - body `{ resourceId }`
  - 更新最近访问时间并返回 `{ document: KnowledgeDocumentDetail }`
- `PATCH /knowledge-docs/:documentId`
  - body `{ resourceId, content }`
  - 从正文首个 H1 更新标题，缺失则保留原标题
  - 返回 `{ document: KnowledgeDocumentDetail }`
- `PATCH /knowledge-docs/:documentId/favorite`
  - body `{ resourceId, favorite: boolean }`
- `DELETE /knowledge-docs/:documentId?resourceId=...`

内容长度 `1..200_000`；搜索词 trim 后最长 100；`tab` 仅 `recent|favorites`；`sort` 仅 `recent|created`。

## 前端设计

### 路由与组件

- `#/knowledge` → `KnowledgeRoute`
- `#/knowledge/:documentId` → `KnowledgeDocumentRoute`
- 新增 `components/knowledge/document-list.tsx`
- 新增 `components/knowledge/document-editor.tsx`
- 新增 `components/knowledge/confirm-dialog.tsx`
- 新增 `lib/knowledge-base-api.ts`

### 列表状态

- Tab、搜索词、排序为本地状态；搜索防抖 250ms。
- 请求迟到不得覆盖新搜索结果。
- 收藏与删除成功后更新本地行；删除前弹确认框。
- 加载、空结果、错误状态均有可见反馈。

### 编辑器状态

- 挂载时调用 `visit` 获取正文并更新最近访问时间。
- `isEditing=false` 时 Milkdown 只读。
- `draft === document.content` 表示无 diff；“更新”禁用。
- 点击“更新”调用 PATCH，成功后回到只读态。
- 返回时 `isEditing && dirty` 弹出拦截框：
  - 继续编辑：关闭弹窗。
  - 放弃更改：不保存，返回列表。
  - 保存并返回：先 PATCH，成功后返回列表；失败则留在编辑器并展示错误。

### Milkdown

扩展现有 `MarkdownEditor`：

- 新增 `readOnly?: boolean`。
- 新增 `minimal?: boolean`；知识库编辑页传 `true`，关闭 Crepe 自带 Toolbar 与 BlockEdit，现有对话侧栏保持默认行为。
- 创建后调用 `crepe.setReadonly(readOnly)`，属性变化时同步。
- 继续通过 `markdownUpdated` 输出 Markdown。

### 对话区

- 成功状态展示 `documentId` 对应的知识库链接。
- 移除文件路径、复制路径和“打开所在文件夹”能力。
- 移除 `revealKnowledgeDocRun` 与相关 context/hook 方法。

## 测试与验收

- 仓库：建表幂等、保存幂等、搜索、排序、收藏过滤、归属隔离、更新、删除。
- 工作流：保存步骤写库，输出 `documentId`，相同 runId 重试不重复。
- 路由：200/400/404/204 与参数校验。
- Web API：请求路径、方法、body 与错误传播。
- 列表：Tab、搜索防抖、排序、收藏、删除确认。
- 编辑器：只读默认、编辑切换、diff、更新、未保存拦截三种选择。
- Milkdown：`setReadonly` 随属性变化，关闭自带工具栏。
- 回归：`pnpm --filter agent test && pnpm --filter agent typecheck`；`pnpm --filter web test && pnpm --filter web typecheck && pnpm --filter web lint`。
