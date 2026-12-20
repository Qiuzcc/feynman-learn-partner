# 语义字号与知识文档阅读、编辑体验 实现计划

> **面向代理式工作者：** 必需子技能为 `superpowers:executing-plans`。按仓库约定在当前工作区 Inline Execution，逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 补全语义字号约束，保留现有页面的视觉，按两份确认原型完成知识详情与右侧编辑区。

**架构：** 全局主题和 `cn` 管理 UI 字号。两个功能通过 `components/markdown` 的同一编辑器选择不同排版密度，详情路由持有文档和请求，对话工作流持有分阶段草稿，聊天页持有面板尺寸。

**技术栈：** React 19、TypeScript、Tailwind CSS 4、ESLint 9、better-tailwindcss 4、Crepe 7.24、CodeMirror、Vitest、Testing Library、Playwright。

**规格：** [设计与验收条件](../specs/2026-12-20-knowledge-typography-design.md) · [详情原型](../prototypes/2026-12-20-knowledge-detail.html) · [右栏对比原型](../prototypes/2026-12-20-knowledge-panel-comparison.html)

## 全局约束

- 本文件只安排后续开发。执行完整计划时按 Task 1–9 顺序，每项单独一次提交，无额外 worktree 或子代理。开始前记录 `git status --short` 和 `git rev-parse --short HEAD`，保留用户改动。每次只暂存本任务文件，检查 `git diff --cached --check` 和 `git diff --cached --stat` 后再提交。预先存在的文档和原型不自动暂存。
- 命令从仓库根目录运行。下文以 `src/` 开头的路径均相对 `apps/web/`。遵循 [Web 开发约定](../../../apps/web/AGENTS.md) 和 [模块边界](../../../apps/web/ARCHITECTURE.md)。跨模块引用有变化时运行 `pnpm --filter web check:deps`，预期没有新增依赖违规。不给共享层引入 features 或 assistant-ui，不从未直接声明的传递依赖导入，不增加包，不更改 API、路由、全局设置或普通聊天消息样式。
- 标准档 UI 字号为 hero 32、page / stat 30、title 18、body 16、meta 14、caption 12。正文两档均为 16，comfortable 与 compact 的 H1/H2/H3 分别为 28/24/19 与 22/20/17。按 rem 实现，验证 90% / 100% / 110% 和明暗主题。保留原 12 个 assistant-ui 特例和 warn 级别。基线 `aea0f9a` 有 `session-provider.tsx` 的 Hooks 警告，执行时重新记录，分开报告。
- 为逻辑变更补充行为测试，先确认预期失败，再实现并运行同一命令。纯排版使用真实浏览器对照计算样式、截图和交互，避免按 CSS 源码、类名字符串或像素快照固化实现。调试时使用 `pnpm --filter web dev` 返回的实际地址和可丢弃的测试数据。每项完成后运行 `pnpm --filter web typecheck` 及 `pnpm --filter web lint`，除 Task 2 暂时揭示的存量字号问题外不引入新警告。

## 审查重点

1. 输入最后一个字或改完代码就快捷保存，服务端应收到最新值且只调用一次。见 Task 7。
2. 首标题重复、章节重名、短文或图表延迟撑高，目录和进度应准确且正文不丢失。见 Task 5、8。
3. 面板收起再打开、拖动宽度、切换工作流阶段，当前草稿应保留且不能串到下一阶段。见 Task 4、9。
4. 取消与返回的确认框共用，放弃后应恢复正确内容和去向，保存失败仍可继续。见 Task 7。
5. 收藏或保存期间切文档、换身份，旧响应不能覆盖新内容、报错或跳转。见 Task 6、7。

---

## 文件与职责

| 位置 | 变动和职责 |
| --- | --- |
| `src/globals.css`、`src/lib/utils.ts`，新增 `src/lib/utils.test.ts` | UI 刻度、响应式修饰和合并规则 |
| `apps/web/eslint.config.mjs`，新增 `apps/web/scripts/typography.test.ts` | 共享限制模式与真实 ESLint 验证 |
| `src/components/welcome-hero.tsx`、`src/features/knowledge-base/knowledge-page.tsx`、`src/features/retelling/{overview-page,room-page}.tsx` | 六处语义字号回迁 |
| `src/components/markdown/markdown-editor.{tsx,css}`、`markdown-editor.test.tsx`、`markdown-editor.integration.test.tsx` | 作用域排版、实例生命周期、变更同步与内容集成 |
| 同目录新增 `markdown-reading.tsx`、`markdown-reading.test.tsx`、`markdown-outline.ts`、`markdown-outline.test.ts` | 只读展示、首标题判断与标题索引，隔离编辑器内部结构 |
| `src/features/knowledge-base/document-{page,editor}.tsx` 及对应 `.test.tsx`，新增 `document-toolbar.tsx` | 页面数据、工具栏、标题区、收藏与离开意图 |
| 同目录新增 `document-outline.tsx`、`document-outline.test.tsx` | 目录开合、焦点、定位和进度 |
| `src/features/knowledge-doc/knowledge-doc-panel.tsx`、`src/features/chat/pages/chat-page.tsx` 及对应 `.test.tsx` | 工作流展示和分栏收起，回归现有 `knowledge-doc-exchange.test.tsx` |
| `apps/web/ARCHITECTURE.md` | 同步编辑器与调用方的职责，不放宽依赖规则 |

## 阶段一 · 补全语义字号和 lint

### Task 1：主题字号与 cn 合并

**文件：** 修改 `src/globals.css`、`src/lib/utils.ts`，新增 `src/lib/utils.test.ts`。

**接口：** 保持 `cn` 调用方式，新增 `text-hero`、`text-page`、`text-stat` 及配套行高。

- [ ] **1.** 用现有 `cn` 写同前缀后者覆盖、不同断点共存、保留颜色和行高修饰的双向测试。

```ts
expect(cn('text-title text-primary', 'text-hero')).toBe('text-primary text-hero')
expect(cn('text-stat', 'text-body')).toBe('text-body')
expect(cn('text-page', 'sm:text-stat')).toBe('text-page sm:text-stat')
```

- [ ] **2.** 运行 `pnpm --filter web test src/lib/utils.test.ts`，确认新增角色无法正确互斥或颜色被合并。
- [ ] **3.** 在主题集中定义 hero 的 2rem 与 1.25，page 引用 3xl 及其 36/30 行高，stat 引用同一刻度和 1.25 行高。扩展 `createCn` 的 `font-size` 组，保持既有四级和 2xs。
- [ ] **4.** 重跑步骤 2，预期全通过。运行 `pnpm --filter web build` 验证主题编译，检查旧页面无变化。
- [ ] **5.** 提交 `git commit -m "feat(web): 补全主标题和统计值的语义字号"`。

### Task 2：补齐 ESLint 漏检并保护现有例外

**文件：** 修改 `apps/web/eslint.config.mjs`，新增 `apps/web/scripts/typography.test.ts`。

**接口：** 以 Web 根目录为 `cwd`，用 `ESLint.lintText(source, { filePath })` 加载实际配置，按 `better-tailwindcss/no-restricted-classes` 筛选消息，校验 `severity === 1`。

- [ ] **1.** 普通组件路径覆盖 `className` 和 `cn()`，每个用例单独输入。至少包括 `text-3xl`、`sm:text-9xl/8`、`text-sm!`、`!text-xl`、`text-[.875rem]`、`text-[length:var(--size)]`、`text-[min(2rem,7cqw)]`、`sm:[font-size:clamp(1rem,2vw,2rem)]` 和 `@max-[761px]:[--text-3xl:1.5625rem]`。测试字符串在运行时构造为 TSX 输入，避免样本自身被 lint 当成应用组件。

```ts
const [report] = await eslint.lintText(source, { filePath })
expect(report.fatalErrorCount).toBe(0)
expect(report.messages.filter(m => m.ruleId === ruleId).map(m => m.severity))
  .toEqual(restricted ? [1] : [])
```

- [ ] **2.** 加入 `text-foreground`、`text-[#192849]`、`text-[color:var(--ink)]`、`text-center`、语义类和状态前缀的放行用例。以 `src/components/assistant-ui/elements/markdown-text.tsx` 和普通组件作对照，只有前者放行标准尺寸，两者均限制任意字号。
- [ ] **3.** 运行 `pnpm --filter web test scripts/typography.test.ts`，确认大字号与变量覆写漏报。
- [ ] **4.** 提取共用任意值规则，覆盖数字、长度提示、calc / var / min / max / clamp、任意 font-size 和字号变量声明。普通组叠加 2xs 至 9xl 的标准尺寸限制。保持 12 个例外路径，提示改用七个语义角色。
- [ ] **5.** 重跑步骤 3，预期通过。运行 `pnpm --filter web lint`，按文件与元素列出新识别的警告，区分同一标题的多个类。对颜色误报修正规则，真实遗漏移交 Task 3。
- [ ] **6.** 提交 `git commit -m "fix(web): 补齐语义字号检查的尺寸和变量覆盖"`。

## 阶段二 · 无视觉变化迁移

### Task 3：迁移四个组件的六处元素

**文件：** 修改 `src/globals.css`、`src/components/welcome-hero.tsx`、`src/features/knowledge-base/knowledge-page.tsx`、`src/features/retelling/overview-page.tsx`、`src/features/retelling/room-page.tsx`。

**接口：** 使用 Task 1 角色。`welcome-heading`、`library-heading`、`retelling-prompt` 是局部响应式修饰，组件不直接改 Tailwind 尺寸变量。

- [ ] **1.** 先复现 Task 2 警告。浏览器记录六处的 computed font-size、line-height、行数和截图。知识库测 380 / 381 / 760 / 761px 容器，欢迎页测 360 / 640px，复述室覆盖 sm 两侧、辅助和展开态。
- [ ] **2.** 欢迎页使用 hero 和 `min(2rem, 7.4cqw)`，知识库使用 page 并按 <761 / <381px 调整为 1.5625 / 1.3125rem。检查主题工具类优先级，避免普通组件层被 utilities 覆盖。
- [ ] **3.** 概览标题使用 page、两个数值使用 stat。复述室保留 title，只有 `!support && !expanded` 且满足 sm 时使用 `clamp(1.45rem, 2.36vw, 2.15rem)`、行高 1.52。
- [ ] **4.** 运行 `pnpm --filter web test welcome-hero knowledge-page overview-page room-page scripts/typography` 和 `pnpm --filter web lint`，预期测试通过、字号警告清零。对照步骤 1 在三档字号下无新增换行、溢出、行高变化或布局移动。
- [ ] **5.** 提交 `git commit -m "refactor(web): 将欢迎页知识库和费曼复述迁回语义字号"`。

## 阶段三 · 共享 Markdown 排版

### Task 4：共享编辑器实现两档排版

**文件：** 修改 `src/components/markdown/markdown-editor.tsx`、`markdown-editor.css`、`markdown-editor.test.tsx`、`markdown-editor.integration.test.tsx`，修改 `src/features/knowledge-base/document-editor.tsx`、`src/features/knowledge-doc/knowledge-doc-panel.tsx` 和 `apps/web/ARCHITECTURE.md`。

**接口：** 新增 `MarkdownEditorProps.density?: 'comfortable' | 'compact'`，默认 `comfortable`。详情显式传 comfortable，面板显式传 compact。

- [ ] **1.** 在现有 Crepe 测试中让同一编辑器先编辑，再变密度和只读状态。验证公开的密度标记、首次默认值、单一实例、草稿未被重置。集成测试检查两档代码复制、CodeMirror 只读恢复和 Mermaid 操作不触发 `onChange`。
- [ ] **2.** 运行 `pnpm --filter web test markdown-editor mermaid-host mermaid-preview document-editor knowledge-doc-panel`，确认缺少密度输入对应的根标记。浏览器记录同文档当前两处排版。
- [ ] **3.** 根节点输出 `data-density`，不加入创建实例的 effect 依赖。将现有正文、标题、列表、段落和引用规则改读局部变量。两档正文行高 1.85 / 1.7，段距 16 / 12、列表 8 / 4、章节上距 36 / 24，标题行高约 1.4。处理嵌套与首尾间距，保留主题、表格、代码、图片、公式和图表。
- [ ] **4.** 接入两个入口并记录职责。保留 `scrollable={false}`、`flushOnBlur`、详情 `minimal`、面板 `hideToolbar` 和原有阶段键。不要修改消息区的阅读列。
- [ ] **5.** 重跑步骤 2 的测试及 `pnpm --filter web check:deps`，预期全通过。浏览器对照同一段文字的两档行距、真实聊天消息、块内滚动、主题切换与撤销。
- [ ] **6.** 提交 `git commit -m "feat(web): 为共享 Markdown 编辑器增加两档文档排版"`。

## 阶段四 · 落地两份确认原型

### Task 5：详情阅读态的标题和导入标记

**文件：** 新增 `src/components/markdown/markdown-reading.tsx`、`markdown-reading.test.tsx`，修改同目录 `markdown-editor.tsx`、`markdown-editor.css`、`markdown-editor.integration.test.tsx`。

**接口：** 新增 `MarkdownEditorProps.readingTitle?: string` 和 `onTitleMatch?: (matches: boolean) => void`。`matchesTitle(first: Element | null, title: string): boolean` 只比较首个有效内容块。`readingTitle` 存在时才启用详情适配，`readOnly` 控制展示切换。

- [ ] **1.** 用真实 Crepe 加载样例，先确认标题、OCR 注释、font 标记在解析后分别是什么节点以及编辑后序列化结果。覆盖同名 H2、含强调的首标题、空白、前置正文、重复标题、独立 OCR、配对 font、残缺标记和代码中的相同文本。
- [ ] **2.** 运行 `pnpm --filter web test markdown-reading markdown-editor.integration`，确认缺少只读展示功能。目标断言包括 `expect(screen.getByText('图片识别文字')).toBeVisible()` 和 `expect(onChange).not.toHaveBeenCalled()`。
- [ ] **3.** 仅在编辑器适配层识别已验证的节点，首标题按纯文本压缩空白后比较。只读时隐藏匹配的首标题，编辑时恢复。回报匹配变化供外层标题区使用。排除代码、图表、辅助控件与非首部同名标题。
- [ ] **4.** 对完整 OCR 提供可展开的纯文本，对配对 font 只展示内容。将展示控件隔离在编辑文档模型外，保持源节点和序列化内容不变。不向 Crepe 回灌过滤结果，不使用 `innerHTML`，无法安全识别的内容保持原文。若真实编辑器不保留这些标记，先记录最小复现，单独评审解析层调整，不隐式引入第二套渲染器。
- [ ] **5.** 重跑步骤 2。对照未开启适配的同文档，读写往返后只修改无关段落，断言 OCR 和 font 内容仍在、代码逐字不变、未执行标签属性、右栏不折叠。检查切换文档后无残留控件。
- [ ] **6.** 提交 `git commit -m "feat(web): 在知识阅读态处理重复标题和导入标记"`。

### Task 6：详情单行工具栏、标题区与收藏

**文件：** 新增 `src/features/knowledge-base/document-toolbar.tsx`，修改同目录 `document-page.tsx`、`document-editor.tsx`、`document-page.test.tsx`、`document-editor.test.tsx`。

**接口：** 复用 `knowledgeApi(scope).setKnowledgeDocumentFavorite(id: string, favorite: boolean)`。`DocumentPage` 持有 `favoritePending`，向工具栏提供 `onToggleFavorite: () => void`。`DocumentEditor` 通过 `readingTitle` 和 `onTitleMatch` 控制重复标题。`estimateMinutes(content: string): number | null` 放在文档展示模块内部。

- [ ] **1.** 页面测试覆盖初次只读、单个可见文档名、无效时间、空内容、400 与 401 个非空白字符、侧栏开关与返回路径。收藏覆盖成功、失败、双击、403/404、旧文档晚到和身份切换，故意让收藏结果带不同正文。
- [ ] **2.** 运行 `pnpm --filter web test document-page document-editor`，确认缺少收藏与元信息。保留原有加载、访问失败、保存后只读及后退测试。
- [ ] **3.** 用详情专属 60px 工具栏替换原 PageHeader 和独立操作栏，保持加载、错误态可导航。复用 `PanelToggle`、`useDesktopTrafficLightInset` 和拖拽安全区。标题滚出前不在工具栏重复显示。阅读态接入收藏与编辑，保留原保存路径，目录在 Task 8 接入。
- [ ] **4.** 详情区限定 1104px、水平 32px、正文有效宽度 752px，扣除编辑器重复内边距。标题区上距 48px、标题 hero / 1.4、元信息 meta、分隔线。≤600px 时用集中样式收至 1.65rem，按钮保留可访问名称。按规格处理首标题，进入编辑时若首块承担标题，则在本次编辑期间隐藏外层大标题，避免首字改动引起页面跳动。日期取 `updatedAt`，字数去空白后除以 400 向上取整。
- [ ] **5.** 写入期间互斥，延续由 origin、userId、epoch 和 documentId 组成的请求键以及取消检查。只把当前收藏响应的 `favorite`、`updatedAt` 合回文档，不更新草稿。失败呈现可读错误，资源不可用时 replace 回列表。
- [ ] **6.** 重跑步骤 2，预期通过。浏览器核对首屏与窄屏、桌面展开和折叠时的工具栏安全区。确认收藏成功后重新访问仍正确。
- [ ] **7.** 提交 `git commit -m "feat(web): 合并知识详情工具栏并展示文档信息和收藏"`。

### Task 7：编辑、取消及快捷保存的一致行为

**文件：** 修改 `src/components/markdown/markdown-editor.tsx`、`markdown-editor.test.tsx`、`markdown-editor.integration.test.tsx` 和 `src/features/knowledge-base/document-{page,editor}.tsx`、`document-toolbar.tsx`、`document-{page,editor}.test.tsx`。复用现有 `confirm-dialog.tsx`。

**接口：** 新增 `MarkdownEditorHandle = { flush(): void }`，通过 React ref 暴露已注册的 `listener.flush()`。页面持有 `LeaveIntent = 'cancel' | 'back'`，`requestLeave(intent: LeaveIntent): void` 与 `save(returnAfter: boolean): Promise<void>` 复用同一份最新草稿。

- [ ] **1.** 测试正文和 CodeMirror 尚未失焦就按 Cmd/Ctrl+S、未修改、输入法合成、弹窗打开、重复按键。让 mock 的 `flush()` 同步回传最后一个字符，断言 `expect(update).toHaveBeenCalledWith(id, latest)` 及 `expect(update).toHaveBeenCalledTimes(1)`。
- [ ] **2.** 为取消和返回分别测试无变更、继续编辑、放弃、保存、失败重试。放弃后再次编辑并撤销不能找回丢弃的文本。增加换身份后旧保存成功或 404 不回填、不跳转的测试。
- [ ] **3.** 运行 `pnpm --filter web test markdown-editor document-page document-editor confirm-dialog`，确认取消和快捷保存用例失败。
- [ ] **4.** 用同步 ref 与 React 草稿状态并行记录 `onChange`，加载、放弃、保存成功时一并重置。快捷键、保存与离开都先 flush，再读取 ref 比较最新正文。切勿无条件重新序列化未编辑的 Markdown。快捷键仅作用于当前编辑页，卸载、遮罩和弹窗期间不拦截。
- [ ] **5.** 切换编辑中、未保存、保存中三个可读状态。保存期间同步编辑器及代码块只读，禁止并发操作。保持普通读写切换的实例和位置。显式放弃脏草稿时用独立重置序号开启干净编辑会话，避免旧撤销栈复活。
- [ ] **6.** 复用三选一弹窗，取消意图保存或放弃后回到本文阅读，返回意图完成后去列表。失败在原上下文可重试。保存只传正文，采用返回的规范文档，保留浏览器后退原行为。
- [ ] **7.** 重跑步骤 3，预期全部通过。真实浏览器中连续输入后立刻保存、刷新核对最后一字，检查取消与返回的焦点恢复。
- [ ] **8.** 提交 `git commit -m "feat(web): 完善知识详情取消编辑和快捷保存流程"`。

### Task 8：自适应目录、滚动定位和阅读进度

**文件：** 新增 `src/components/markdown/markdown-outline.ts`、`markdown-outline.test.ts`、`src/features/knowledge-base/document-outline.tsx`、`document-outline.test.tsx`，修改 `src/components/markdown/markdown-editor.tsx`、`src/features/knowledge-base/document-editor.tsx`、`document-toolbar.tsx`、`document-editor.test.tsx`。

**接口：** 编辑器导出 `MarkdownHeading = { key: string; level: number; text: string; element: HTMLElement }` 类型与 `onHeadingsChange?: (items: MarkdownHeading[]) => void` 属性。`observeHeadings(root: HTMLElement, emit: (items: MarkdownHeading[]) => void): () => void` 负责订阅及清理。页面只使用标题目标和自身滚动容器。

- [ ] **1.** 测试同名章节独立跳转、首标题去重、代码及引用内伪标题、编辑标题后刷新、短文、末节不足一屏、图表加载后重新计算、切文档清理。验证目录键盘操作和宽窄切换时的焦点。
- [ ] **2.** 运行 `pnpm --filter web test markdown-outline document-outline document-editor`，确认缺少目录与定位行为。
- [ ] **3.** 在 Markdown 层按顶层 H1–H6 的实际顺序生成稳定标识，复用首标题判断，不依赖标题文本唯一性。仅有订阅时观察文档变化，合并同帧通知，卸载时解除。页面补文档起点，不虚构章节。少于两个可导航项时移除目录入口。
- [ ] **4.** 实现 ≥980px 吸顶 200px 目录和 `clamp(48px, 6.3cqw, 104px)` 列间距，关闭后正文居中。窄屏浮层支持选择、Escape、遮罩关闭、焦点恢复和 `aria-expanded`，不覆盖宽屏偏好。
- [ ] **5.** 监听正文滚动与内容尺寸变化。顶栏标题随大标题离开视口出现。按实际位置更新 `aria-current="location"` 和 2px 进度线，滚动距离为零时隐藏，触底激活末节。锚点不被工具栏遮挡，尊重减少动态效果偏好。
- [ ] **6.** 重跑步骤 2，预期全通过。浏览器拖过 979/980px、展开 OCR、修改章节、加载图表并检查滚动进度。切文档后旧项与滚动位置均清空。
- [ ] **7.** 提交 `git commit -m "feat(web): 为知识详情增加响应式目录和阅读进度"`。

### Task 9：对话右侧知识面板和跨入口验收

**文件：** 修改 `src/features/knowledge-doc/knowledge-doc-panel.tsx`、`knowledge-doc-panel.test.tsx`、`src/features/chat/pages/chat-page.tsx`、`chat-page.test.tsx`。回归 `src/features/knowledge-doc/knowledge-doc-exchange.test.tsx`、`workspace-run.test.tsx`，同步 `apps/web/ARCHITECTURE.md`。

**接口：** `KnowledgeDocPanel({ onClose }: { onClose?: () => void })`，由 `ChatPage` 传入 `() => docPanelRef.current?.collapse()`。沿用 `stageKey(run): string | null`、`useKnowledgeDocContext()` 和左侧卡片操作。

- [ ] **1.** 测试收起按钮仅触发分栏收起、输入后立即收起再打开仍保留草稿。大纲切正文、新 run 和旧阶段草稿分别测试。覆盖放弃中只读、停滞刷新、失败、已放弃与成功去详情，断言面板未新增确认和保存入口。
- [ ] **2.** 运行 `pnpm --filter web test knowledge-doc-panel knowledge-doc-exchange workspace-run chat-page`，确认收起入口缺失。检查现有失焦和阶段同步测试仍有效。
- [ ] **3.** 实现文件图标、60px 面板头、文字状态标签与收起按钮。保留状态文案和左侧卡片操作。空态展示完整 `/生成知识文档` 命令。沿用 320px 最小、480px 默认、60% 最大和聊天区 360px 最小，右栏 <480px 用 16px 横向留白，其余用 32px。
- [ ] **4.** 核对 compact、斜杠菜单、隐藏拖柄及工具栏、取消期间只读和失焦同步。面板收起不触发放弃、保存或重置阶段。更新职责说明，重跑步骤 2，预期全通过。
- [ ] **5.** 同一测试文档按“生成大纲 → 修改 → 确认正文 → 修改 → 保存到知识库 → 打开详情 → 编辑保存 → 重新访问”走通。验证长英文、中文列表、引用、表格、代码、公式、图片和 Mermaid。另用含 OCR 与 font 的导入文档核对只读和编辑往返。
- [ ] **6.** 按规格对照两份原型。详情容器 600 / 979 / 980 / 1440px，面板 320 / 479 / 480 / 640px，检查三档字号、明暗主题、键盘、缩放与滚动。记录环境、截图和差异，原型演示控件不进入产品。
- [ ] **7.** 逐条运行以下收尾命令，预期依赖、类型、全量测试和构建通过，lint 无字号及新增警告，工作区无意外改动。失败时修复本次引入的问题并重跑，既有问题单列。

```sh
pnpm --filter web check:deps
pnpm --filter web typecheck
pnpm --filter web lint
pnpm --filter web test
pnpm --filter web build
git diff --check
git status --short
```

- [ ] **8.** 提交 `git commit -m "feat(web): 统一对话区知识文档面板与详情页的视觉"`。核对任务提交与状态，向用户汇报实际执行结果和未覆盖环境。
