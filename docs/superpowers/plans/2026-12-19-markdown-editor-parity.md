# Markdown 编辑器与对话区阅读体验统一实现计划

> **面向代理式工作者**　使用 superpowers:executing-plans 在当前工作区 Inline Execution，按复选框跟踪，每个 Task 单独提交。用户审阅两份文档后开始产品改动。

**目标**　让知识文档生成面板、知识库阅读和编辑沿用对话排版，并在原编辑器内完成 Mermaid 浏览和源码修改。

**架构**　对话区保留 Streamdown，编辑器保留 Crepe。共享应用 CSS 变量，由编辑器适配 ProseMirror 和 CodeMirror。仅在 Mermaid 代码块内通过 Portal 复用 Streamdown 图表能力。

**技术栈**　React、TypeScript、Tailwind CSS、Crepe 7.24.0、CodeMirror 6、KaTeX、Streamdown 2、Vitest、Testing Library、Chromium。

**规格**　[方案 A 设计与验收 A1–A5](../specs/2026-12-19-markdown-editor-parity-design.md)。用户已确认计划，复选框表示实施进度。

## 全局约束

- 以下命令从仓库根目录运行。路径中的 src 均指 apps/web/src。使用仓库 pnpm 与锁定版本。执行前核对 git status、apps/web/AGENTS.md 和 apps/web/ARCHITECTURE.md。不新建 worktree，不派发子代理。
- 保持 features → components/markdown 的方向。assistant-ui 只作基准，禁止两个渲染模块直接互引。保持 MarkdownEditor、草稿、保存和阶段切换契约；不新增持久状态，不恢复卡片预览，不改 API、数据库、代码生成文件或依赖白名单。
- Task 3 依赖设计中两项显式依赖获批。保持 @milkdown/crepe 7.24.0 和现有 Streamdown、KaTeX；不引入另一份 Mermaid 或 CodeMirror 运行时。
- 行为变更先用真实失败验证，再做最小实现。外观只通过浏览器同文对照、计算样式和人工检查验收，不在单测中锁定类名、尺寸、按钮文案或快照。每次提交前运行该任务测试、git diff --check 并仅暂存列明的改动。执行时第一项提交纳入本规格与计划，之后随各任务更新勾选状态。

## 执行记录

- Task 3 给 createCodeConfig 传入复制回调，由编辑器负责反馈和计时器的清理。Task 4 在真实编辑器中复现只读切换后源码仍不可编辑，补充声明锁文件已有的 @codemirror/state 6.7.6，详见规格中的依赖决策。
- Task 5 在浏览器复现了源码编辑后立即保存遗漏末次输入。CodeMirror 失焦没有触发外层编辑器的失焦回调，现由编辑器根捕获该事件并同步草稿。知识库和右侧生成面板的模拟保存请求均包含最后一次输入。
- 在 Chromium 中分别加载 Web 和桌面前端构建，用模拟接口检查同文排版、列表、表格、公式、代码、图表与两个保存入口。另检查三档字号、窄屏控件、图表切换语言、源码纠错、撤销、复制、SVG 下载、失败重试和切换文档。遮罩和卸载由真实 Crepe 集成测试覆盖。
- 在独立 Electron 45.7.0 测试窗口中加载桌面前端构建，切换两扇窗口焦点前后，滚动位置均为 170px，图表节点保持相同，初始会话请求共一次。全屏和 Esc 退出正常。未连接真实后端，未测试已打包的桌面安装程序。
- Web 依赖检查、类型检查、lint、82 个测试文件中的 690 个测试和两种构建均通过。保留 session-provider.tsx 的既有 Hooks 警告和 Vite 大分块提示。

## 审查重点

1. 窄面板中嵌套列表、长表格、代码和公式共存时，列表续行对齐，只有超宽块横向滚动。见 Task 1–3。
2. 中文输入、只读切换、失焦后立即保存时，草稿不漏字，纯预览无脏标记。见 Task 1、5。
3. 普通围栏、LaTeX、空图、错误图、含反引号的图表混排时，错误局限于单块，原文仍可编辑。见 Task 2–4。
4. 同源图表被快速修改、删除、改语言或切文档时，各自显示最新状态，迟到结果不得回填。见 Task 4、5。
5. 全屏、滚轮、切主题、工作区遮罩或卸载时，图表不抢文档滚动，遮罩外无残留内容。见 Task 5。

## 文件与职责

| 文件（相对 apps/web） | 职责 |
| --- | --- |
| src/globals.css | 统一应用变量与阅读列断点，删除迁入编辑器的重复配色 |
| src/components/markdown/markdown-editor.tsx、markdown-editor.test.tsx | 编辑器根、Crepe 配置、预览宿主生命周期、只读和失焦同步 |
| src/components/markdown/markdown-editor.css（新） | 仅作用于编辑器的基础排版、特殊块和主题 |
| src/features/knowledge-doc/knowledge-doc-panel.tsx、src/features/knowledge-base/document-editor.tsx | 容器宽度、边距和垂直滚动所有权 |
| package.json、仓库根 pnpm-lock.yaml | Task 3 的直接依赖声明 |
| src/components/markdown/markdown-code.ts（新） | CodeMirror 高亮扩展与预览配置 |
| src/components/markdown/mermaid-preview.tsx、mermaid-preview.test.tsx（新） | 单个图表展示、控制与局部错误恢复 |
| src/components/markdown/mermaid-host.ts、mermaid-host.test.ts（新） | 清洗后占位发现、块身份、变更与清理 |
| src/components/markdown/markdown-editor.integration.test.tsx（新） | 独立于现有 Crepe mock，覆盖真实编辑器与插件集成 |
| ARCHITECTURE.md | 记录 Markdown 样式归属、图表边界、生命周期及验证入口 |

## 公共验收样本

用同一份本地 Markdown 加载一条助手回复、一个待确认正文和一篇知识库文档。生成面板再测一次大纲。使用本地模拟响应，无需修改真实用户文档。

- 首行 H1，顺序包含 H2–H6、中英文长段、链接、粗斜体、删除线、行内代码、多段引用、分隔线、空段、嵌套编号与任务列表。
- 三列左中右对齐表与一张宽表、超长 URL、等比大图、指定宽度小图和失效图片。行内公式、长块公式、错误公式。
- ts 围栏、无语言围栏、未知语言、两个相同的 mermaid 围栏（flowchart LR 后换行 A --> B），另加空图、错误图和含连续反引号的源码。
- 窄面板约 400px、普通知识库列 768px、宽容器至少 1120px。分别检查小、标准、大和明暗模式，另测跟随系统切换。记录前后同文截图，临时文件仅用于验收。

---

### Task 1：阅读列、主题与基础排版

**文件与接口**　修改 src/globals.css、src/components/markdown/markdown-editor.tsx、src/features/knowledge-doc/knowledge-doc-panel.tsx、src/features/knowledge-base/document-editor.tsx。新建 src/components/markdown/markdown-editor.css。保留 MarkdownEditorProps。编辑器根提供本地样式作用域；两入口通过容器 CSS 变量传入横向内边距，scrollable 仅决定滚动行为。

- [x] **1. 基线**　在浏览器加载公共样本，记录旧编辑器标题过大、大号正文仍为 16px 和左右 120px 的问题。确认当前知识库编辑与只读共用实例。
- [x] **2. 主题与层级**　在 common、frame 之后引入局部样式，迁移 globals.css 的暗色映射，两个主题均覆盖 Crepe 前景、背景、表面、交互和错误状态。应用 sans、mono 与 rem，按规格表实现 H1–H6、段落、强调、链接、引用、分隔线和行内代码。限定内容选择器，排除辅助节点与控件，消除首尾额外间距。
- [x] **3. 入口与滚动**　让知识库外层负责滚动并传 scrollable={false}，移除重复 p-4、max-w-3xl 和 Crepe 默认大内边距。使用容器查询，低于 720px 占满，720px 起最大 768px，1120px 起最大 960px。知识库列内左右 1.5rem、上下 1rem。生成面板原 ScrollViewport 负责滚动，左右 32px、上下 16px，小于 480px 左右 16px。保留隐藏拖柄和斜杠菜单行为。
- [x] **4. 验证 A1、A5**　运行 `pnpm --filter web test markdown-editor.test.tsx knowledge-doc-panel.test.tsx document-editor.test.tsx markdown-text.test.tsx`，预期全部通过。对照公共样本，标准字号正文 16/26、大号 17.6/28.6，首行无额外空白；光标、列表缩进、中文输入、撤销、只读切换和主题变化不丢内容。确认对话区无变化。
- [x] **5. 提交**　`feat(web): 对齐知识文档与对话区的主题和基础排版`。

### Task 2：列表、表格、图片与数学公式

**文件与接口**　扩展 src/components/markdown/markdown-editor.css。复用 Crepe ListItem、Table、ImageBlock、Latex 的现有节点和事件，不引入业务参数。回归使用 src/components/markdown/markdown-editor.test.tsx 和 src/components/assistant-ui/elements/markdown-text.test.tsx。

- [x] **1. 复核现状**　在 Task 1 样本中检查列表项是否叠加段距、表格是否撑开页面、图片与公式是否裁切。记录窄面板、只读和编辑态差异。
- [x] **2. 列表与表格**　对齐标记和首行基线，每级约 1.25rem、项间 0.25rem。单元格左右 0.75rem、上下 0.375rem。保留列对齐、任务点击、表格拖动和选区。只给内容滚动层设置横向溢出，避免裁掉操作菜单。
- [x] **3. 图片与公式**　对照实际对话图片和公式，适配行内及块图片的宽度、比例、圆角、间距和错误占位。保留用户尺寸与调整手柄。保持 KaTeX 专用字形，长公式块内滚动，行内公式随文字基线排列。
- [x] **4. 验证 A2**　运行 `pnpm --filter web test markdown-editor.test.tsx markdown-text.test.tsx knowledge-doc-panel.test.tsx`。在浏览器验证多级列表回车、Tab、复选框、表格增删行列、图片改宽、公式编辑和撤销；检查普通正文滚动条与选择范围。
- [x] **5. 提交**　`style(web): 统一文档列表表格图片与公式的阅读样式`。

### Task 3：普通代码块与高亮主题

**文件与接口**　修改 apps/web/package.json、pnpm-lock.yaml、src/components/markdown/markdown-editor.{tsx,css}。新建同目录 markdown-code.ts 和 markdown-editor.integration.test.tsx。提供 `createCodeConfig(): CodeMirrorFeatureConfig`，类型取自 @milkdown/crepe/feature/code-mirror。调用方用 featureConfigs[Crepe.Feature.CodeMirror]，保留原 features、语言集、复制和 LaTeX。

- [x] **1. 基线与依赖**　确认设计中的直接依赖已获批准。检查明亮主题代码仍显示 oneDark。运行 `pnpm --filter web add --save-exact @codemirror/language@6.13.1 @lezer/highlight@1.2.5`，用 `pnpm --filter web why @codemirror/language` 和锁文件差异确认没有引入多份运行实例或升级无关包。
- [x] **2. 保持编辑行为**　用真实 Crepe 挂载含 ts 和未知语言围栏的文档。记录复制原文与只读切换的既有行为，禁止以颜色或高亮类名作断言。仅补齐缺失的行为覆盖，例如触发复制后 `expect(writeText).toHaveBeenCalledWith(source)`。按需提供 jsdom 缺失的观察器和测量 API，浏览器承担真实布局检查。
- [x] **3. 实现主题**　用 syntaxHighlighting(classHighlighter) 替换默认 oneDark 主题扩展，保留 Crepe 内置语言、快捷键与延迟加载。通过局部 CSS 对齐浅深色语法配色、代码顶部工具栏、背景、等宽字号、行号、选择和横向滚动。不要依赖 CodeMirror 生成的随机类名。
- [x] **4. 验证 A2**　运行 `pnpm --filter web test markdown-editor markdown-text`、`pnpm --filter web typecheck`、`pnpm --filter web check:deps`。浏览器检查语言切换、未知语言、长行复制、空块输入、撤销和原地切主题；检查 KaTeX 仍能显示。
- [x] **5. 提交**　`feat(web): 让文档代码块高亮跟随应用主题`。

### Task 4：Mermaid 图表展示、源码编辑与错误恢复

**文件与接口**　新建 src/components/markdown/mermaid-host.ts、mermaid-host.test.ts、mermaid-preview.tsx、mermaid-preview.test.tsx。修改同目录 markdown-code.ts、markdown-editor.tsx、markdown-editor.css、markdown-editor.integration.test.tsx。引用 Task 3 的 createCodeConfig。保持 MarkdownEditor 的公开参数不变。

- `renderMermaidMarker(language: string, content: string): HTMLElement | null` 为 mermaid 返回只含标志和文本的占位，其他语言返回 null。
- `observeMermaidHosts(root: HTMLElement, publish: (hosts: MermaidHost[]) => void): () => void`。每项包含稳定的块 id、目标元素、源码和源码编辑状态。用当前块 DOM 身份区分重复内容。
- `MermaidPreview({ source, editing }: { source: string; editing: boolean })` 只处理一块源码，静态 Streamdown 加现有 @streamdown/mermaid。编辑器按稳定块 id 创建 Portal，目标与源码标记分离。

- [x] **1. 失败测试**　独立的真实 Crepe 集成测试先覆盖“合法图生成 SVG，单纯查看不会触发修改”。断言 `expect(diagram.querySelectorAll('.node')).toHaveLength(2)`、`expect(onChange).not.toHaveBeenCalled()`。运行 `pnpm --filter web test markdown-editor.integration`，确认失败来自当前仅显示源码。先排除观察器与 SVG 测量缺失导致的环境错误。
- [x] **2. 验证宿主契约**　给 mermaid-host.test.ts 添加同文两块、非目标语言、空源码、特殊字符和删除清理用例。先跑 `pnpm --filter web test mermaid-host` 确认失败。实现 renderPreview 同步占位，使用 textContent 保存源码。用真实 Crepe 检查 PreviewPanel 清洗后文本可逆、可创建独立挂载点。若清洗破坏占位，先调整占位结构，禁止绕过清洗或修改依赖包。
- [x] **3. 管理块生命周期**　观察范围仅限本编辑器的代码块预览。首次扫描后仅处理新增、替换和移除的相关块，忽略 Portal 内 SVG 变化。避免全局 id 和按源码共享状态。清理时断开观察、撤销计时和挂载，迟到事件不更新卸载组件。使用原生切换能力使 Mermaid 初始看图，可编辑时切换源码与完成；只读不得修改。注意 previewOnlyByDefault 作用于所有预览。仅在确认 Mermaid 占位后同步对应块的原生预览切换状态，不替换普通代码或 LaTeX 的默认行为。
- [x] **4. 图表渲染红绿测试**　先在 mermaid-preview.test.tsx 验证正常、多图、空图、错误恢复、混合大小写和围栏内反引号，运行 `pnpm --filter web test mermaid-preview` 确认缺失行为。构造单一围栏，长度大于源码最长连续反引号且至少为 3。配置局部错误展示、原文复制、重试。编辑中按块延后 250ms，完成立即显示最新图。更新以当前版本为准，过期图不能覆盖新图。
- [x] **5. 验证 A3**　运行 `pnpm --filter web test mermaid-host mermaid-preview markdown-editor markdown-text`、`pnpm --filter web typecheck`。在浏览器确认图表源码切换、语法修正、撤销、快速输入、改语言、移除、同源重复图和未完成时切换文档。保存后重开，仍是原始围栏且周边 Markdown 无污染。
- [x] **6. 提交**　`feat(web): 在知识文档中渲染和编辑 Mermaid 图表`。

### Task 5：图表交互与跨入口验收

**文件与接口**　扩展 src/components/markdown/mermaid-preview.tsx、mermaid-preview.test.tsx、markdown-editor.tsx、markdown-editor.css、markdown-editor.integration.test.tsx。修改 src/features/knowledge-base/document-editor.tsx 及 document-editor.test.tsx，回归 src/features/knowledge-doc/knowledge-doc-panel.test.tsx 和 workspace-run.test.tsx。更新 apps/web/ARCHITECTURE.md。消费 Task 4 的 MermaidPreview 与 observeMermaidHosts；通过现有工作区遮罩上下文收起图表浮层，业务草稿仍归入口管理。

- [x] **1. 写失败测试**　覆盖图内滚轮、全屏退出、遮罩和卸载、立即确认、同一文档只读切换。对图内派发可取消的 wheel，断言 `expect(wheel.defaultPrevented).toBe(false)` 且内部缩放监听未收到事件。遮罩后检查全屏副本消失，撤销遮罩后不自动重开。编辑后立即确认，断言保存收到最新源码，纯图表操作无草稿变更。运行 `pnpm --filter web test mermaid-preview markdown-editor knowledge-doc-panel document-editor` 并核对缺失行为。
- [x] **2. 完成交互**　知识库入口与右侧面板都使用 flushOnBlur，先验证最后一次输入在保存前可见，避免在未同步时提交旧草稿。启用 Streamdown 的平移、缩放、复位、复制源码、下载与全屏，移除与 Crepe 重复的操作。沿用对话的 capture + passive 滚轮策略，不调用 preventDefault。处理窄屏操作栏、键盘焦点与 Esc。通过 useWorkspaceMasked 和局部 Portal 生命周期清除遮罩外内容，不改变正文、普通代码、公式和只读权限。
- [x] **3. 核验 A4、A5**　在 Web 和桌面构建用公共样本完成 A1–A5；验证源码变更后立即确认、取消与保存失败恢复，切文档后无旧图，打开全屏后遮罩、切换应用再恢复不跳读。真实桌面窗口与模拟浏览器结果分开记录。更新架构文档，明确编辑器拥有的局部展示状态、依赖方向和升级 Crepe 时要验证的占位契约。
- [x] **4. 全量验证**　依次运行 `pnpm --filter web check:deps`、`pnpm --filter web typecheck`、`pnpm --filter web lint`、`pnpm --filter web test`、`pnpm --filter web build`、`VITE_BACKEND_BASE_URL=http://127.0.0.1:4111 pnpm --filter web build:desktop`。检查退出码、失败用例、已有警告和产物差异，确认没有新增依赖违规或改动生成文件。
- [x] **5. 提交**　`feat(web): 对齐图表交互并保护知识文档编辑状态`。检查 git status、任务提交及全部验收证据，记录未验证项。
