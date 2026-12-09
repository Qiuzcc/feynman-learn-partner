# 明暗主题模式实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在现有 shadcn token 之上接入 next-themes，让界面支持 light / dark / system 三态切换、持久化并跟随系统偏好，入口位于对话侧栏底部。

**Architecture:** 用一层薄封装 `components/theme/theme-provider.tsx` 固定 next-themes 的项目配置（class 属性、system 默认、存储 key），在 `layout.tsx` 包裹 body；`components/theme/theme-toggle.tsx` 基于 `useTheme` 做三态循环，挂载后再读取主题避免 hydration 不一致；`ThreadSidebar` 底部新增 footer 承载它。现有 CSS token 与 Streamdown 的 `dark:` 高亮不改。

**Tech Stack:** Next.js 16 App Router, React 19, next-themes 0.4.6, Tailwind CSS 4, shadcn/ui（base-nova）, lucide-react, Vitest + Testing Library, pnpm workspace.

**Spec:** `docs/superpowers/specs/2026-12-09-theme-mode-design.md`

## Global Constraints

- 在当前工作区 inline 执行；不使用 worktree，不使用 subagent-driven-development。
- 只用 pnpm workspace 命令（`pnpm --filter web ...`）。
- next-themes 版本固定 `0.4.6`；配置 `attribute="class"`、`defaultTheme="system"`、`enableSystem`、`enableColorScheme`、`disableTransitionOnChange`、`storageKey="mastra-demo.theme"`。
- 不修改 `app/globals.css` 中的 token 定义，不修改 `markdown-text.tsx` 的 `shikiTheme`。
- 切换控件只用现有 `Button`（`variant="ghost"`、`size="icon-sm"`）与 lucide 的 `SunIcon` / `MoonIcon` / `MonitorIcon`。
- 界面文案用英文，与现有「New conversation」等保持一致。
- 不创建 Git 提交，除非用户明确要求。

## Review Focus

- 已持久化 dark 时刷新首屏：`<html>` 首帧即带 `.dark`，且控制台无 hydration 不匹配警告。Task 1 在布局上挂 `suppressHydrationWarning` 并用真实 dev 服务器确认首帧 class（Task 3 验证步骤）。
- 选择 system 后操作系统切换外观：页面必须实时跟随，而不是停在旧值。Task 2 断言选择 system 时调用 `setTheme('system')`，由 next-themes 负责监听 `prefers-color-scheme`。
- 没有 Provider 的隔离渲染（单测、Storybook、局部预览）：`useTheme()` 返回 `undefined` 主题时不得抛错或渲染空白。Task 2 增加 `theme: undefined` 回退为 system 的用例。
- 原生滚动条与表单控件配色：`color-scheme` 必须随模式变化，否则暗色下出现亮色滚动条。Task 1 断言 `document.documentElement.style.colorScheme`。
- 侧栏底部新增 footer 不得挤压或遮挡会话列表滚动区：footer 放在 `nav` 之外、`shrink-0`，列表仍是唯一滚动容器。Task 3 实现时保持结构，并在验证步骤检查视口高度较小时的滚动行为。

## File Structure

- `apps/web/package.json`、`pnpm-lock.yaml`：新增 `next-themes@0.4.6`。
- `apps/web/components/theme/theme-provider.tsx`：客户端 Provider 封装，固定配置并导出存储 key。
- `apps/web/components/theme/theme-provider.test.tsx`：配置生效行为测试（class、resolvedTheme、color-scheme）。
- `apps/web/components/theme/theme-toggle.tsx`：三态循环按钮。
- `apps/web/components/theme/theme-toggle.test.tsx`：循环顺序、`setTheme` 调用、无 Provider 回退。
- `apps/web/app/layout.tsx`：`suppressHydrationWarning` + Provider 包裹。
- `apps/web/components/chat/thread-sidebar.tsx`：底部 footer 承载控件。
- `apps/web/components/chat/thread-sidebar.test.tsx`：footer 控件存在性。

---

### Task 1: 接入 next-themes Provider 与布局

**Files:**
- Modify: `apps/web/package.json`, `pnpm-lock.yaml`
- Create: `apps/web/components/theme/theme-provider.tsx`
- Create: `apps/web/components/theme/theme-provider.test.tsx`
- Modify: `apps/web/app/layout.tsx`

**Interfaces:**
- Consumes: 无（首个任务）。
- Produces:
  - `ThemeProvider({ children }: { children: ReactNode })` —— 客户端组件，来自 `@/components/theme/theme-provider`。
  - `THEME_STORAGE_KEY: string`，值为 `'mastra-demo.theme'`。

- [ ] **Step 1: 安装依赖并核对本地类型**

```bash
pnpm --filter web add next-themes@0.4.6
```

安装后读 `apps/web/node_modules/next-themes/dist/index.d.ts`，确认 `ThemeProviderProps` 与 `useTheme()` 返回类型（`theme`、`setTheme`、`resolvedTheme` 的可空性）。若 prop 名称与计划不一致，以本地声明为准调整实现，不要凭记忆猜测。

- [ ] **Step 2: 写失败的 Provider 行为测试**

创建 `apps/web/components/theme/theme-provider.test.tsx`。`vitest.setup.ts` 已把 `matchMedia` 桩成 `matches: false`，因此 system 应解析为 light。

```tsx
import { render, screen } from '@testing-library/react'
import { useTheme } from 'next-themes'
import { afterEach, describe, expect, it } from 'vitest'

import { ThemeProvider } from './theme-provider'

function Probe() {
  const { theme, resolvedTheme } = useTheme()
  return <span data-testid="probe">{`${theme}|${resolvedTheme}`}</span>
}

afterEach(() => {
  localStorage.clear()
  document.documentElement.className = ''
  document.documentElement.removeAttribute('style')
})

describe('ThemeProvider', () => {
  it('resolves the system preference and applies it to <html>', async () => {
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )

    expect(await screen.findByText('system|light')).toBeInTheDocument()
    expect(document.documentElement).toHaveClass('light')
    expect(document.documentElement.style.colorScheme).toBe('light')
  })
})
```

- [ ] **Step 3: 运行测试确认 RED**

```bash
pnpm --filter web test -- theme-provider.test.tsx
```

Expected: FAIL，`Failed to resolve import "./theme-provider"`。

- [ ] **Step 4: 实现 Provider**

创建 `apps/web/components/theme/theme-provider.tsx`：

```tsx
'use client'

import { ThemeProvider as NextThemesProvider } from 'next-themes'
import type { ReactNode } from 'react'

export const THEME_STORAGE_KEY = 'mastra-demo.theme'

export function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      enableColorScheme
      disableTransitionOnChange
      storageKey={THEME_STORAGE_KEY}
    >
      {children}
    </NextThemesProvider>
  )
}
```

- [ ] **Step 5: 运行测试确认 GREEN**

```bash
pnpm --filter web test -- theme-provider.test.tsx
```

Expected: PASS。若 `resolvedTheme` 未及时写入，改用 `findByText` 的异步断言等待 effect，不要放宽 class / colorScheme 断言。

- [ ] **Step 6: 在布局中接线**

修改 `apps/web/app/layout.tsx`：`<html>` 增加 `suppressHydrationWarning`（首屏脚本会在 hydration 前改写 class），`<body>` 内用 `ThemeProvider` 包住 `{children}`。保留现有 `Geist` 字体与 `cn("font-sans", geist.variable)` 不变。

- [ ] **Step 7: 类型检查**

```bash
pnpm --filter web typecheck
```

Expected: 退出码 0。

### Task 2: 实现三态切换控件

**Files:**
- Create: `apps/web/components/theme/theme-toggle.tsx`
- Create: `apps/web/components/theme/theme-toggle.test.tsx`

**Interfaces:**
- Consumes: `useTheme` from `next-themes`；`Button` from `@/components/ui/button`。
- Produces:
  - `ThemeToggle(): JSX.Element` —— 无 props 的客户端组件，循环 `light → dark → system → light`。
  - `THEME_CYCLE: readonly ['light', 'dark', 'system']`，`ThemePreference = 'light' | 'dark' | 'system'`。

- [ ] **Step 1: 写失败的切换测试**

创建 `apps/web/components/theme/theme-toggle.test.tsx`，用 `vi.hoisted` 暴露可变主题与 spy：

```tsx
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  theme: { current: 'light' as string | undefined },
  setTheme: vi.fn(),
}))

vi.mock('next-themes', () => ({
  useTheme: () => ({ theme: mocks.theme.current, setTheme: mocks.setTheme }),
}))

import { ThemeToggle } from './theme-toggle'

beforeEach(() => {
  mocks.theme.current = 'light'
  mocks.setTheme.mockClear()
})

describe('ThemeToggle', () => {
  it('cycles light → dark → system', async () => {
    const user = userEvent.setup()
    mocks.theme.current = 'light'
    render(<ThemeToggle />)

    await user.click(await screen.findByRole('button', { name: 'Switch to dark theme' }))
    expect(mocks.setTheme).toHaveBeenLastCalledWith('dark')

    mocks.theme.current = 'dark'
    await user.click(await screen.findByRole('button', { name: 'Switch to system theme' }))
    expect(mocks.setTheme).toHaveBeenLastCalledWith('system')

    mocks.theme.current = 'system'
    await user.click(await screen.findByRole('button', { name: 'Switch to light theme' }))
    expect(mocks.setTheme).toHaveBeenLastCalledWith('light')
  })

  it('falls back to system when no provider supplies a theme', async () => {
    mocks.theme.current = undefined
    render(<ThemeToggle />)

    const button = await screen.findByRole('button', {
      name: 'Switch to light theme',
    })
    expect(button).toHaveAttribute('title', 'Switch to light theme')
  })
})
```

- [ ] **Step 2: 运行测试确认 RED**

```bash
pnpm --filter web test -- theme-toggle.test.tsx
```

Expected: FAIL，`Failed to resolve import "./theme-toggle"`。

- [ ] **Step 3: 实现 `ThemeToggle`**

创建 `apps/web/components/theme/theme-toggle.tsx`：

- 模块级常量：`THEME_CYCLE`、`NEXT_THEME`（`light→dark`、`dark→system`、`system→light`）、`NEXT_LABEL`（`Switch to dark theme` / `Switch to system theme` / `Switch to light theme`）、图标映射（`light: SunIcon`、`dark: MoonIcon`、`system: MonitorIcon`，均从 `lucide-react` 具名导入）。
- `normalizeTheme(theme: string | undefined): ThemePreference`：仅接受 `'light' | 'dark'`，其余（`undefined`、`'system'`）归为 `'system'`。
- 组件内用 `useTheme()`；`const [mounted, setMounted] = useState(false)` + `useEffect(() => setMounted(true), [])`；挂载前按 `'system'` 渲染，避免 SSR/hydration 不一致。
- 渲染 `<Button type="button" variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-foreground" aria-label={NEXT_LABEL[current]} title={NEXT_LABEL[current]} onClick={() => setTheme(NEXT_THEME[current])}>`，图标加 `aria-hidden="true"`。

- [ ] **Step 4: 运行测试确认 GREEN**

```bash
pnpm --filter web test -- theme-toggle.test.tsx
```

Expected: PASS（3 种循环状态 + 无 Provider 回退）。

### Task 3: 侧栏接入与全量验证

**Files:**
- Modify: `apps/web/components/chat/thread-sidebar.tsx`
- Modify: `apps/web/components/chat/thread-sidebar.test.tsx`

**Interfaces:**
- Consumes: Task 2 的 `ThemeToggle`。
- Produces: 侧栏底部 footer 中渲染主题控件；`ThreadSidebar` 的 props 不变。

- [ ] **Step 1: 写失败的侧栏测试**

在 `thread-sidebar.test.tsx` 的 `describe('ThreadSidebar')` 中新增：

```tsx
it('renders the theme control in the sidebar footer', () => {
  renderSidebar()
  expect(
    screen.getByRole('button', { name: 'Switch to light theme' }),
  ).toBeInTheDocument()
})
```

- [ ] **Step 2: 运行测试确认 RED**

```bash
pnpm --filter web test -- thread-sidebar.test.tsx
```

Expected: FAIL，找不到该按钮。

- [ ] **Step 3: 在侧栏底部加入 footer**

修改 `thread-sidebar.tsx`：在 `</nav>` 之后、`</aside>` 之前插入：

```tsx
<div className="flex shrink-0 items-center justify-between border-t p-3">
  <span className="text-muted-foreground text-xs">Theme</span>
  <ThemeToggle />
</div>
```

并 `import { ThemeToggle } from '@/components/theme/theme-toggle'`。不得改动 `nav` 的 `flex-1 overflow-y-auto`，保证列表仍是唯一滚动区域。

- [ ] **Step 4: 运行侧栏与控件测试确认 GREEN**

```bash
pnpm --filter web test -- thread-sidebar.test.tsx theme-toggle.test.tsx theme-provider.test.tsx
```

Expected: 全部 PASS。

- [ ] **Step 5: 运行完整验证套件**

分别执行并检查每一项：

```bash
pnpm --filter web test
pnpm --filter web typecheck
pnpm --filter web lint
pnpm --filter web build
```

Expected: 均以 0 退出；构建输出中无 hydration 相关警告。

- [ ] **Step 6: 浏览器确认首屏与切换行为**

```bash
pnpm --filter web dev
```

在浏览器中确认：默认 system 时 `html` 的 class 为 `light`；点击切换为 dark 后 `html.classList` 含 `dark` 且 `style.colorScheme === 'dark'`，页面与代码块同步变深；刷新后保持 dark 且首帧不闪白；切回 system 后 `class` 跟随操作系统外观。记录实际观察结果，不臆测未执行的检查。

## 自评

- **Spec 覆盖**：Provider 配置与布局（Task 1）、三态控件与图标/aria（Task 2）、侧栏 footer（Task 3）、测试与四项命令（Task 3）、不改 token 与 shikiTheme（Global Constraints）。
- **步骤可执行性**：每步给出文件、签名、断言或命令，无「TBD」「适当处理」类空步。
- **类型一致**：`ThemePreference`、`THEME_CYCLE`、`THEME_STORAGE_KEY`、`ThemeToggle`、`ThemeProvider` 在定义任务与消费任务中名称一致。
- **Review Focus 对应**：首屏 class（Task 1 Step 6 + Task 3 Step 6）、system 实时跟随（Task 2 循环用例）、无 Provider 回退（Task 2 第二用例）、color-scheme（Task 1 断言）、footer 不挤压列表（Task 3 Step 3 与 Step 6）。
- **比例**：计划篇幅小于实现加测试的总体量，代码块只保留测试断言与关键签名，不转录组件实现细节。
