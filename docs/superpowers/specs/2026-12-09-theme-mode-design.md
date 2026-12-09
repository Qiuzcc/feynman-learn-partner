# 明暗主题模式设计

## 目标

在现有 shadcn token 体系上补齐运行时，使 light / dark / system 三态可切换、可持久化、跟随系统偏好，且首屏不闪白。切换入口放在对话侧栏底部。

## 现状

- `app/globals.css` 已定义完整的 `:root`（浅色）与 `.dark`（深色）两套 CSS 变量，并注册了 `@custom-variant dark (&:is(.dark *))`。
- 组件层基本只用语义 token（`bg-background`、`text-muted-foreground`、`border` 等）；仅弹窗遮罩、图片放大层、图片删除按钮使用黑色蒙层，两种模式下均成立。
- Streamdown 代码高亮使用 `shikiTheme={["github-light", "github-dark"]}`，实现为 `dark:` 变体，跟随 `.dark` 祖先；因此挂对 class 后代码块自动切换。
- 缺失：没有任何代码向 `<html>` 写入 `.dark`；无持久化、无系统偏好监听、无首屏防闪烁脚本；无切换控件；`layout.tsx` 缺 `suppressHydrationWarning`。

## 范围

- 新增 `next-themes@0.4.6` 依赖（peer 支持 React 19）。
- `app/layout.tsx` 挂 `ThemeProvider`，`<html>` 增加 `suppressHydrationWarning`。
- 新增 `components/theme/theme-toggle.tsx`，三态循环切换。
- `components/chat/thread-sidebar.tsx` 底部新增 footer 承载切换控件。
- 测试、类型检查、lint、构建。

## 非目标

- 不重画配色、不新增语义 token、不做多套品牌主题。
- 不改动消息协议、Agent、线程状态。
- 不修正 `layout.tsx` 中既有的占位 metadata。

## 方案选择

1. **自研零依赖主题层**：`lib/theme.ts` + `useSyncExternalStore` + 自写首屏脚本。完全可控且易测，但需自行维护首屏脚本、系统监听与多标签同步等边界；用户已选择引入成熟库，不采用。
2. **next-themes（采用）**：内置首屏脚本、`localStorage` 持久化、`prefers-color-scheme` 监听与 `color-scheme` 同步，代码量最小；代价是新增一个依赖，首屏脚本与存储细节由库控制。
3. **纯 CSS 媒体查询**：零 JS，但无法提供手动切换，与三态需求冲突，不采用。

## 实现约束

- `ThemeProvider` 配置：`attribute="class"`、`defaultTheme="system"`、`enableSystem`、`enableColorScheme`（默认开启，负责原生控件/滚动条配色）、`disableTransitionOnChange`（避免切换瞬间出现 transition 抖动）、`storageKey="mastra-demo.theme"`，与现有 `mastra-demo.*` 存储命名保持一致。
- Provider 必须是 client component，包住 `body` 内容；`<html>` 必须加 `suppressHydrationWarning`，否则首屏脚本改写 `class` 会触发 hydration 警告。
- 切换控件挂载前不读取 `resolvedTheme`（SSR 为 `undefined`），用挂载标记渲染稳定占位，避免 hydration 不一致与布局跳动。
- 循环顺序：`light → dark → system → light`；当前模式决定图标（Sun / Moon / Monitor）与 `aria-label`（英文，与现有界面文案一致），并带 `title` 提示。
- 控件使用现有 `Button`（ghost、icon size）与 lucide 图标，不自造样式。
- 不修改 `globals.css` 中的 token 定义；代码块高亮无需额外改动。

## 验证

- 侧栏底部可切换三种模式，刷新后保持上次选择。
- 选择 system 时随操作系统外观实时变化；系统切换时页面同步更新。
- 刷新、深链进入时无浅色闪烁；代码块高亮与实际模式一致。
- 原生滚动条、输入框配色跟随模式。
- 新增测试覆盖：三态循环与 `setTheme` 调用、侧栏 footer 渲染控件。
- `pnpm --filter web test`、`typecheck`、`lint`、`build` 全部通过。
