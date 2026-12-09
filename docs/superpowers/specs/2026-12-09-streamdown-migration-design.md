# Streamdown 渲染器迁移设计

## 目标

将助手正文与推理内容的 Markdown 渲染从 `@assistant-ui/react-markdown` 迁移到 `@assistant-ui/react-streamdown`，获得流式 Markdown、Shiki 代码高亮、Mermaid 图表、KaTeX 数学公式和 CJK 文本优化能力。

## 范围

- 保留 `MarkdownText` 组件名称及其在 `thread.aui.tsx`、`reasoning.aui.tsx` 中的调用方式。
- 安装 `@assistant-ui/react-streamdown`、`streamdown`、`@streamdown/code`、`@streamdown/mermaid`、`@streamdown/math` 和 `@streamdown/cjk`。
- 使用 `StreamdownTextPrimitive`，启用 `code`、`mermaid`、`math`、`cjk` 插件及明暗两套 Shiki 主题，并引入 KaTeX 样式。
- 保留现有 GFM、标题、段落、列表、链接、表格、引用、行内代码等视觉样式。
- 配置 Streamdown 及已安装插件的 Tailwind v4 `@source`，确保复制、下载、全屏等控件样式生效。
- 保留 `defer` 的低优先级流式解析行为，使用 Streamdown 默认的不完整 Markdown 修复能力。
- 移除不再使用的 `@assistant-ui/react-markdown` 与直接依赖 `remark-gfm`。
- 增加迁移回归测试，并运行 Web 端测试、类型检查、lint 和构建。

## 非目标

- 不引入 `code`、`mermaid`、`math`、`cjk` 之外的 Streamdown 插件。
- 不修改消息传输协议、Mastra Agent、线程状态或工具调用 UI。
- 不重新设计聊天页面布局。

## 方案选择

1. **保留 react-markdown，自行接入 Shiki 与 Mermaid**：依赖和首屏成本较低，但需要维护流式状态、错误回退和图表组件；用户已明确选择迁移，因此不采用。
2. **迁移 Streamdown，仅启用 code 与 mermaid**：满足最初需求，但无法覆盖调整后的数学公式与 CJK 文本优化需求，因此不采用。
3. **迁移 Streamdown，启用 code、mermaid、math 与 cjk**：完整满足当前需求，复用成熟的流式解析、代码高亮、图表、数学公式和 CJK 优化能力；接受相应依赖与包体积成本，采用此方案。

## 实现约束

- 代码块继续使用 GitHub Light/Dark 主题，跟随现有界面明暗模式。
- Mermaid 使用插件默认的安全与错误回退行为，不允许图表解析失败破坏整条消息。
- 自定义 Markdown 元素样式需要适配 Streamdown 的 `components` API，不再使用旧包的 `memoizeMarkdownComponents`、`useIsMarkdownCodeBlock` 或旧 `CodeHeader`。
- 安装后先核对实际版本的类型导出和渲染行为，再完成组件适配；不凭文档猜测 API。

## 验证

- 普通文本、GFM、行内代码和既有历史消息正常渲染。
- fenced code 显示代码内容并接入 Shiki 高亮配置。
- `mermaid` 代码块由 Mermaid 插件处理，非法图源不会导致消息崩溃。
- 行内与块级数学公式由 KaTeX 渲染，CJK 插件正确接入中文、日文和韩文文本处理链路。
- 工具调用、持久化错误和运行时取消等既有测试保持通过。
- `pnpm --filter web test`、`pnpm --filter web typecheck`、`pnpm --filter web lint` 和 `pnpm --filter web build` 均通过。
