# 知识库单篇导出实现计划

> **面向代理式工作者** 使用 superpowers:executing-plans 在当前工作区内联执行。

**目标** 在知识库详情页一键下载单篇 Markdown。

**架构** DocumentPage 持有已保存文档和错误，DocumentEditor 展示入口。下载逻辑属于知识库，使用浏览器原生 API。

**技术栈** React、TypeScript、Tailwind、Vitest。

**规格** [单篇 Markdown 导出](../specs/2026-12-21-knowledge-markdown-export-design.md)

## 全局约束

沿用现有文档身份和只读状态。保持列表、后端、依赖和共享编辑器不变。

## 审查重点

- 已保存正文中的空行和中文应原样保留。
- 编辑时隐藏入口，保存后使用新标题和新正文。
- 文件名含路径分隔符、重复扩展名或过长时应能保存。
- 下载启动失败时提示重试并回收 URL。
- 320px 宽度下目录、导出和编辑均可点击。

### Task 1：单篇下载与阅读工具栏

**文件** 在 `apps/web/src/features/knowledge-base/` 新增 `export-markdown.ts` 和对应测试，修改 `document-page.tsx`、`document-editor.tsx` 及其测试，在 `document-toolbar.tsx` 中收紧 360px 及以下的按钮间距。在 `apps/web/ARCHITECTURE.md` 更新知识库职责。

**接口** `downloadMarkdown({ title, content }: Pick<KnowledgeDocumentDetail, 'title' | 'content'>): void`，页面以 `onExport: () => void` 传入编辑器。

- [x] 在页面测试断言 `expect(link.download).toBe('新内容.md')`、`expect(await blob.text()).toBe('# 新内容')`，检查编辑时隐藏、失败重试和访问次数。运行 `pnpm --filter web exec vitest run src/features/knowledge-base/document-page.test.tsx`，确认缺少按钮。
- [x] 覆盖文件名、UTF-8 和 URL 释放。用 Blob 和临时下载链接实现下载。添加「导出为 Markdown」按钮，位于「编辑」左侧，按目录断点收起文字。
- [x] 运行 `pnpm --filter web exec vitest run src/features/knowledge-base`、`pnpm --filter web typecheck` 和 `pnpm --filter web lint`，核实结果。浏览器验证下载和窄屏下各按钮的可见性、顺序及宽度。
