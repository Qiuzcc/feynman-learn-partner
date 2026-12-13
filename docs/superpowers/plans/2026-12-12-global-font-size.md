# 全局字号管理与三档调整实现计划

> **面向代理式工作者：** 必需子技能：使用 superpowers:executing-plans，逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 在 Web 端建立统一字号 token，并提供“小 / 标准 / 大”三档即时生效、可持久化的全局字号调整。

**架构：** 通过 `html[data-font-size]` 选择根字号百分比，所有 Tailwind `rem` 字号和布局尺寸同步缩放；`FontSizeProvider` 管理偏好与 `localStorage`，首帧脚本在 React 挂载前恢复档位；设置页新增“外观”标签，使用原生 radio 分段选择并自动保存。

**技术栈：** React 19、TypeScript、Vite、Tailwind CSS 4、TanStack Router、Vitest、Testing Library、ESLint 9、pnpm workspace。

**规格：** `docs/superpowers/specs/2026-12-12-global-font-size-design.md`

## 全局约束

- 在当前工作区 inline 执行；不使用 worktree，不使用 subagent-driven-development。
- 只修改 `apps/web`，不修改 Agent、数据库、HTTP 契约或桌面端原生配置。
- 三档固定为：小 `90%`、标准 `100%`（默认）、大 `110%`。
- 存储 key 固定为 `mastra-demo.font-size`。
- 档位属性固定为 `document.documentElement.dataset.fontSize`，值为 `small | standard | large`。
- 字号选择立即生效并自动保存，不增加“保存”按钮。
- 使用 warn 级 `no-restricted-syntax` 限制新的 `text-[...]`，不引入 Tailwind lint 插件。
- Milkdown Crepe 第一阶段保持独立，不随三档字号改变排版。
- 不新增语义字号层；显式声明 Tailwind 尺寸 token，并增加 `text-2xs: 0.625rem` 承接现有 `10px` 标签。
- 每个产生代码改动的任务单独提交，提交信息使用 Conventional Commits 中文格式。

## 审查重点

- `localStorage` 中保存了非法字号值：页面必须回退到标准档，不能保留错误属性或渲染空白。Task 2 增加非法值测试。
- 浏览器禁用或抛出 `localStorage` 异常：应用仍以标准档启动，切换字号仍在当前会话内生效。Task 2 增加存储不可用测试。
- 用户保存大字号后刷新或深链进入：React 挂载前首帧就必须是大字号，不能先显示标准再跳变。Task 2 扩展首帧脚本测试。
- 大档下固定 `px` 图标、面板和内容宽度造成裁切或遮挡：所有主要页面必须可读、可点击。Task 5 进行桌面与窄屏视觉验收。
- Milkdown 编辑区意外跟随根字号缩放：三档切换后编辑器文字、工具栏和光标布局必须保持不变。Task 5 验证编辑与只读场景。

## 文件结构

- `apps/web/src/globals.css`：显式字号 token 与根字号百分比映射。
- `apps/web/src/font-size-styles.test.ts`：字号 CSS 契约测试。
- `apps/web/src/components/appearance/font-size-provider.tsx`：字号状态、存储和 `data-font-size` 写入。
- `apps/web/src/components/appearance/font-size-provider.test.tsx`：默认值、持久化、非法值和存储异常测试。
- `apps/web/src/app/app.tsx`：挂载 `FontSizeProvider`。
- `apps/web/index.html`：首帧恢复字号档位。
- `apps/web/theme-init.test.ts`：首帧字号初始化测试。
- `apps/web/src/features/settings/appearance-settings.tsx`：外观设置页与三档 radio 控件。
- `apps/web/src/features/settings/appearance-settings.test.tsx`：回显、即时切换、持久化和反馈测试。
- `apps/web/src/routes/settings/appearance.tsx`：外观设置路由。
- `apps/web/src/features/settings/settings-tabs.tsx`：新增外观标签。
- `apps/web/src/features/settings/settings-layout.tsx`：新增 tab panel 索引。
- `apps/web/src/features/settings/settings-layout.test.tsx`：外观路由和键盘导航测试。
- `apps/web/src/test/router.tsx`：路由测试包裹 `FontSizeProvider`。
- `apps/web/src/routeTree.gen.ts`：构建时生成，不手工编辑。
- `apps/web/src/font-size-usage.test.ts`：禁止任意值字号与消息正文 `text-base` 契约测试。
- `apps/web/src/features/chat/assistant-ui/elements/thread.aui.tsx`：消息正文显式 `text-base`。
- `apps/web/src/components/workspace/page-header.tsx`、`placeholder.tsx`、`ui/button.tsx`：收敛任意值字号。
- `apps/web/src/features/knowledge-doc/knowledge-doc-exchange.tsx`：收敛任意值字号。
- `apps/web/src/features/chat/assistant-ui/elements/image.tsx`、`file.tsx`、`media-player.tsx`、`surfaces.tsx`：收敛任意值字号。
- `apps/web/src/features/chat/conversation-list.tsx`：收敛任意值字号。
- `apps/web/eslint.config.mjs`：新增 warn 级字号防回潮规则。

---

### Task 1: 建立字号 token 与根字号缩放

**文件：**
- 创建：`apps/web/src/font-size-styles.test.ts`
- 修改：`apps/web/src/globals.css`

**接口：**
- 使用：无。
- 产出：CSS 契约 `html[data-font-size='small' | 'standard' | 'large']`，分别映射 `90% / 100% / 110%`；字号 token `--text-2xs` 至 `--text-2xl`。

- [ ] **步骤 1：编写失败的字号 CSS 契约测试**

创建 `apps/web/src/font-size-styles.test.ts`，读取 `src/globals.css` 并断言 token 与根字号映射：

```ts
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(process.cwd(), 'src/globals.css'), 'utf8')

describe('全局字号样式契约', () => {
  it('显式声明项目字号 token', () => {
    expect(css).toContain('--text-2xs: 0.625rem;')
    expect(css).toContain('--text-xs: 0.75rem;')
    expect(css).toContain('--text-sm: 0.875rem;')
    expect(css).toContain('--text-base: 1rem;')
    expect(css).toContain('--text-lg: 1.125rem;')
    expect(css).toContain('--text-xl: 1.25rem;')
    expect(css).toContain('--text-2xl: 1.5rem;')
  })

  it.each([
    ['small', '90%'],
    ['standard', '100%'],
    ['large', '110%'],
  ])('将 %s 映射为根字号 %s', (size, percent) => {
    expect(css).toMatch(
      new RegExp(`:root\\[data-font-size='${size}'\\]\\s*\\{\\s*font-size:\\s*${percent};`),
    )
  })
})
```

- [ ] **步骤 2：运行测试确认失败**

运行：`pnpm --filter web test -- font-size-styles.test.ts`

预期：失败，缺少字号 token 和 `data-font-size` 映射。

- [ ] **步骤 3：实现字号 token 与根字号映射**

修改 `apps/web/src/globals.css`：

- 在现有 `@theme inline` 中增加规格第 5 节列出的 `--text-2xs` 至 `--text-2xl` 及对应 line-height token。
- 在 `@layer base` 的 `html` 规则中设置 `font-size: 100%`。
- 增加 `:root[data-font-size='small' | 'standard' | 'large']` 三条映射，值分别为 `90% / 100% / 110%`。
- 不修改颜色、字体族、圆角或动画 token。

- [ ] **步骤 4：运行测试确认通过**

运行：`pnpm --filter web test -- font-size-styles.test.ts`

预期：通过。

- [ ] **步骤 5：提交**

```bash
git add apps/web/src/globals.css apps/web/src/font-size-styles.test.ts
git commit -m "style(web): 建立全局字号令牌与根缩放"
```

---

### Task 2: 实现字号 Provider 与首帧初始化

**文件：**
- 创建：`apps/web/src/components/appearance/font-size-provider.tsx`
- 创建：`apps/web/src/components/appearance/font-size-provider.test.tsx`
- 修改：`apps/web/src/app/app.tsx`
- 修改：`apps/web/index.html`
- 修改：`apps/web/theme-init.test.ts`

**接口：**
- 使用：Task 1 的 `data-font-size` CSS 契约。
- 产出：
  - `FONT_SIZE_STORAGE_KEY: string`，值为 `'mastra-demo.font-size'`。
  - `FontSizePreference = 'small' | 'standard' | 'large'`。
  - `FontSizeProvider({ children }: { children: ReactNode })`。
  - `useFontSize(): { fontSize: FontSizePreference; setFontSize: (next: FontSizePreference) => void }`。

- [ ] **步骤 1：编写失败的 Provider 测试**

创建 `apps/web/src/components/appearance/font-size-provider.test.tsx`，覆盖：

```ts
function Probe() {
  const { fontSize, setFontSize } = useFontSize()
  return (
    <button type="button" onClick={() => setFontSize('small')}>
      {fontSize}
    </button>
  )
}
```

测试用例与断言：

- 无存储值：渲染按钮 `standard`，`document.documentElement.dataset.fontSize === 'standard'`。
- 存储 `large`：按钮显示 `large`，根属性为 `large`。
- 存储 `invalid`：按钮显示 `standard`，根属性为 `standard`。
- 从标准档点击按钮：根属性变为 `small`，`localStorage.getItem('mastra-demo.font-size') === 'small'`。
- mock `Storage.prototype.getItem` 抛错：仍渲染 `standard`，不抛异常。

每个用例后清理 `localStorage`、根 `data-font-size` 和 mocks。

- [ ] **步骤 2：运行测试确认失败**

运行：`pnpm --filter web test -- font-size-provider.test.tsx`

预期：失败，Provider 模块不存在。

- [ ] **步骤 3：实现字号 Provider**

创建 `apps/web/src/components/appearance/font-size-provider.tsx`：

- 导出存储 key、类型、Provider 和 hook。
- 使用 React Context 保存当前档位。
- 读取存储时校验 `small | standard | large`，其他值回退 `standard`。
- 读取和写入 `localStorage` 都捕获异常。
- 切换时先更新根属性，再更新 React 状态和存储。
- 挂载时用当前状态同步根属性，保证非首帧入口也正确。

- [ ] **步骤 4：运行 Provider 测试确认通过**

运行：`pnpm --filter web test -- font-size-provider.test.tsx`

预期：通过。

- [ ] **步骤 5：编写失败的首帧字号测试**

扩展 `apps/web/theme-init.test.ts`：

- 初始化前删除 `document.documentElement.dataset.fontSize`。
- 增加 `small`、`standard`、`large` 三档存储值测试。
- 增加缺失值和非法值回退 `standard` 测试。
- 增加 `localStorage.getItem` 抛错测试：脚本不抛异常，字号回退 `standard`，主题仍按 `system` 解析。
- 断言内联脚本执行后、React 挂载前根属性已经正确。

- [ ] **步骤 6：运行首帧测试确认失败**

运行：`pnpm --filter web test -- theme-init.test.ts`

预期：新增字号用例失败，现有主题用例继续通过。

- [ ] **步骤 7：实现首帧字号初始化并接线应用**

修改 `apps/web/index.html` 现有内联脚本：

- 主题存储读取改为 `try/catch`，读取失败时使用 `system`，避免存储异常中断整个首帧脚本。
- 读取 `mastra-demo.font-size`，仅接受 `small | standard | large`，否则使用 `standard`。
- 字号存储读取同样使用 `try/catch`，失败时写入 `standard`。
- 写入 `document.documentElement.dataset.fontSize`。
- 保留现有主题初始化逻辑和 `matchMedia` 解析。

修改 `apps/web/src/app/app.tsx`：

```text
ThemeProvider
└── FontSizeProvider
    └── RouterProvider
```

- [ ] **步骤 8：运行相关测试与类型检查**

```bash
pnpm --filter web test -- font-size-provider.test.tsx theme-init.test.ts
pnpm --filter web typecheck
```

预期：测试通过，类型检查退出码 0。

- [ ] **步骤 9：提交**

```bash
git add apps/web/src/components/appearance/font-size-provider.tsx apps/web/src/components/appearance/font-size-provider.test.tsx apps/web/src/app/app.tsx apps/web/index.html apps/web/theme-init.test.ts
git commit -m "feat(web): 添加全局字号偏好与首屏初始化"
```

---

### Task 3: 新增外观设置页与三档切换

**文件：**
- 创建：`apps/web/src/features/settings/appearance-settings.tsx`
- 创建：`apps/web/src/features/settings/appearance-settings.test.tsx`
- 创建：`apps/web/src/routes/settings/appearance.tsx`
- 修改：`apps/web/src/features/settings/settings-tabs.tsx`
- 修改：`apps/web/src/features/settings/settings-layout.tsx`
- 修改：`apps/web/src/features/settings/settings-layout.test.tsx`
- 修改：`apps/web/src/test/router.tsx`
- 修改：`apps/web/src/routeTree.gen.ts`（构建生成）

**接口：**
- 使用：Task 2 的 `FontSizeProvider` 与 `useFontSize`。
- 产出：`AppearanceSettings(): JSX.Element`，路由 `/settings/appearance`。

- [ ] **步骤 1：编写失败的外观设置测试**

创建 `apps/web/src/features/settings/appearance-settings.test.tsx`，使用 `FontSizeProvider` 包裹组件。

断言：

- 页面标题为 `外观`。
- 说明文案为 `调整整个应用的显示比例，设置会自动保存。`
- 存在三个 radio：`小`、`标准`、`大`。
- 无存储值时 `标准` 为选中状态。
- 点击 `大` 后：`大` 选中，根属性为 `large`，存储值为 `large`，出现 `已切换为大字号`。
- 页面不存在 `保存设置` 按钮。

- [ ] **步骤 2：运行测试确认失败**

运行：`pnpm --filter web test -- appearance-settings.test.tsx`

预期：失败，组件不存在。

- [ ] **步骤 3：实现外观设置页**

创建 `apps/web/src/features/settings/appearance-settings.tsx`：

- 使用 `useFontSize()` 读取和更新档位。
- 使用原生 `input type="radio"` 与 `label` 实现分段选择。
- 选项值固定为 `small | standard | large`，文案固定为 `小 | 标准 | 大`。
- 使用现有卡片、边框、文本颜色和焦点样式，不引入新 UI 依赖。
- 切换后显示 `aria-live="polite"` 的轻量反馈。

- [ ] **步骤 4：运行外观设置测试确认通过**

运行：`pnpm --filter web test -- appearance-settings.test.tsx`

预期：通过。

- [ ] **步骤 5：编写失败的路由与标签测试**

更新 `apps/web/src/features/settings/settings-layout.test.tsx`：

- 在直接访问参数表中增加 `['/settings/appearance', '外观']`。
- 增加断言：`/settings/models` 下存在 `外观` tab，且 `aria-selected="false"`。
- 点击 `外观` 后路径变为 `/settings/appearance`，tab panel 索引为 `3`。
- 键盘 `End` 聚焦并激活 `外观`，`Home` 仍回到 `模型管理`。

修改 `apps/web/src/test/router.tsx`：用 `FontSizeProvider` 包裹 `RouterProvider`，使真实路由测试具备应用级字号上下文。

- [ ] **步骤 6：运行路由测试确认失败**

运行：`pnpm --filter web test -- settings-layout.test.tsx`

预期：新增外观路由与标签断言失败。

- [ ] **步骤 7：接入路由与标签**

- 创建 `apps/web/src/routes/settings/appearance.tsx`，渲染 `AppearanceSettings`。
- 修改 `settings-tabs.tsx`，在会话配置后增加 `{ to: '/settings/appearance', label: '外观' }`。
- 修改 `settings-layout.tsx` 的路径索引数组，顺序为 models、web-search、conversation、appearance。
- 不修改 `/settings` 默认重定向，仍进入 `/settings/models`。

- [ ] **步骤 8：生成路由树并运行验证**

```bash
pnpm --filter web build
pnpm --filter web test -- appearance-settings.test.tsx settings-layout.test.tsx
pnpm --filter web typecheck
pnpm --filter web lint
```

预期：构建生成 `apps/web/src/routeTree.gen.ts`；测试、类型检查和 lint 通过。检查生成文件包含外观路由。

- [ ] **步骤 9：提交**

```bash
git add apps/web/src/features/settings/appearance-settings.tsx apps/web/src/features/settings/appearance-settings.test.tsx apps/web/src/routes/settings/appearance.tsx apps/web/src/features/settings/settings-tabs.tsx apps/web/src/features/settings/settings-layout.tsx apps/web/src/features/settings/settings-layout.test.tsx apps/web/src/test/router.tsx apps/web/src/routeTree.gen.ts
git commit -m "feat(web): 新增外观设置与三档字号切换"
```

---

### Task 4: 收敛任意值字号并增加防回潮规则

**文件：**
- 创建：`apps/web/src/font-size-usage.test.ts`
- 修改：`apps/web/src/components/workspace/page-header.tsx`
- 修改：`apps/web/src/components/workspace/placeholder.tsx`
- 修改：`apps/web/src/components/ui/button.tsx`
- 修改：`apps/web/src/features/knowledge-doc/knowledge-doc-exchange.tsx`
- 修改：`apps/web/src/features/chat/assistant-ui/elements/image.tsx`
- 修改：`apps/web/src/features/chat/assistant-ui/elements/file.tsx`
- 修改：`apps/web/src/features/chat/assistant-ui/elements/media-player.tsx`
- 修改：`apps/web/src/features/chat/assistant-ui/elements/surfaces.tsx`
- 修改：`apps/web/src/features/chat/conversation-list.tsx`
- 修改：`apps/web/src/features/chat/assistant-ui/elements/thread.aui.tsx`
- 修改：`apps/web/eslint.config.mjs`

**接口：**
- 使用：Task 1 的 `text-2xs / text-xs / text-sm / text-base` token。
- 产出：源码中不再存在 `text-[...]` 字号类；ESLint 对新增任意值字号发出 warn。

- [ ] **步骤 1：编写失败的源码字号契约测试**

创建 `apps/web/src/font-size-usage.test.ts`：

- 递归读取 `apps/web/src` 下的 `.ts`、`.tsx`、`.css` 文件。
- 排除 `*.test.ts`、`*.test.tsx`、`routeTree.gen.ts` 和测试目录。
- 收集所有匹配 `/text-\[[^\]]+\]/g` 的文件与行号。
- 断言集合为空。
- 读取 `thread.aui.tsx`，断言 assistant 和 user message content 的 class 都包含 `text-base`。

- [ ] **步骤 2：运行测试确认失败**

运行：`pnpm --filter web test -- font-size-usage.test.ts`

预期：失败，报告现有 22 处任意值字号和两处缺失的 `text-base`。

- [ ] **步骤 3：收敛现有字号类**

按规格映射表修改：

- `text-[10px]` → `text-2xs`
- `text-[11px]` → `text-xs`
- `text-[13px]` → `text-sm`
- `text-[13.5px]` → `text-sm`
- `text-[0.8rem]` → `text-xs`

在 `thread.aui.tsx` 的两处消息内容 class 中增加 `text-base`，保留其他类名和现有行高。

- [ ] **步骤 4：增加 warn 级 ESLint 规则**

修改 `apps/web/eslint.config.mjs`，在现有 `rules` 中增加 `no-restricted-syntax`：

- 级别：`warn`。
- 选择器同时匹配 `Literal[value=/text-\[[^\]]+\]/]` 和 `TemplateElement[value.raw=/text-\[[^\]]+\]/]`。
- 提示文案：`请使用 text-2xs / text-xs / text-sm 等全局字号令牌，避免任意值字号`。

- [ ] **步骤 5：运行测试、lint、类型检查和构建**

```bash
pnpm --filter web test -- font-size-usage.test.ts
pnpm --filter web lint
pnpm --filter web typecheck
pnpm --filter web build
```

预期：字号契约测试通过；lint 无 error、无本次字号 warning；类型检查和构建通过。

- [ ] **步骤 6：提交**

```bash
git add apps/web/src/font-size-usage.test.ts apps/web/src/components/workspace/page-header.tsx apps/web/src/components/workspace/placeholder.tsx apps/web/src/components/ui/button.tsx apps/web/src/features/knowledge-doc/knowledge-doc-exchange.tsx apps/web/src/features/chat/assistant-ui/elements/image.tsx apps/web/src/features/chat/assistant-ui/elements/file.tsx apps/web/src/features/chat/assistant-ui/elements/media-player.tsx apps/web/src/features/chat/assistant-ui/elements/surfaces.tsx apps/web/src/features/chat/conversation-list.tsx apps/web/src/features/chat/assistant-ui/elements/thread.aui.tsx apps/web/eslint.config.mjs
git commit -m "refactor(web): 收敛字号类并添加防回潮规则"
```

---

### Task 5: 视觉验收与最终回归

**文件：**
- 修改：仅当视觉验收发现实际回归时，修改对应组件或 `apps/web/src/globals.css`。
- 测试：复用并运行全部 Web 测试。

**接口：**
- 使用：Task 1–4 的完整字号系统。
- 产出：三档字号在主要页面、明暗主题和窄屏下无裁切、溢出或字号闪烁；Milkdown 编辑器保持独立。

- [ ] **步骤 1：启动开发服务器**

```bash
pnpm --filter web dev
```

在浏览器打开 `http://127.0.0.1:3000/#/settings/appearance`。

- [ ] **步骤 2：验证设置页与持久化**

- 依次选择小、标准、大，确认页面文字和布局即时变化。
- 确认每次选择后 `localStorage['mastra-demo.font-size']` 与根 `data-font-size` 一致。
- 刷新页面，确认首帧保持所选档位。
- 直接访问 `/#/settings/appearance`，确认当前档位正确回显。
- 确认页面没有保存按钮，反馈文案简短且可被屏幕阅读器读取。

- [ ] **步骤 3：验证主要页面**

在小、标准、大三档下检查：

- `/#/`：会话列表、侧栏、用户消息气泡、assistant Markdown、代码块、表格、引用、列表、附件和 Tooltip。
- `/#/settings/models`、`/#/settings/web-search`、`/#/settings/conversation`：标签、卡片、输入框和按钮。
- `/#/knowledge`：知识库列表。
- `/#/knowledge/:documentId`：知识文档编辑与只读预览。

重点检查大档下的按钮文案、图标点击区域、面板边界和固定宽度容器。

- [ ] **步骤 4：验证 Milkdown 独立性**

在知识文档编辑页切换三档字号，确认：

- 编辑器正文字号保持约 `16px` 基准。
- 工具栏、块编辑按钮、链接浮层和光标布局不随档位缩放。
- 只读预览与编辑模式表现一致。

- [ ] **步骤 5：验证明暗主题与窄屏**

- 在 light/dark 下重复关键页面检查。
- 使用窄屏视口检查设置标签横向滚动、内容不溢出、radio 控件可操作。
- 确认没有新增 hydration 或控制台错误。

- [ ] **步骤 6：修复发现的问题并提交**

若发现回归，按最小范围修复，并重新执行相关测试与视觉检查。提交信息根据实际改动使用 `fix(web): ...`；若无代码问题，本步骤不产生提交。

- [ ] **步骤 7：运行最终质量门禁**

```bash
pnpm --filter web test
pnpm --filter web typecheck
pnpm --filter web lint
pnpm --filter web build
pnpm exec prettier --check docs/superpowers/specs/2026-12-12-global-font-size-design.md docs/superpowers/plans/2026-12-12-global-font-size.md apps/web/src apps/web/index.html apps/web/eslint.config.mjs
```

预期：全部测试通过，类型检查退出码 0，lint 无 error，构建成功，Prettier 无格式差异。
