# 侧栏宽度记忆改为会话级存储 实现计划

> **面向代理式工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans，逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 把左右侧栏宽度记忆从 `localStorage` 改为 `sessionStorage`，使布局只在本次应用运行期间生效、关闭后重置。

**架构：** 两处 `useDefaultLayout` 都注入同一个 `workspaceLayoutStorage` 适配器，只需替换适配器内部的存储介质，不触碰布局组件。sessionStorage 的会话语义天然满足"刷新保留、关闭窗口/退出应用清空"。

**技术栈：** React 19、react-resizable-panels 4.27.2、Vitest + jsdom、TypeScript

**规格：** `docs/superpowers/specs/2026-12-12-session-scoped-layout-memory-design.md`

## 全局约束

- 适配器必须保留 SSR 守卫：`typeof window === 'undefined'` 时 `getItem` 返回 `null`、`setItem` 不抛错。
- `LayoutStorage` 接口签名不变，调用方 `app-shell.tsx` / `chat-page.tsx` 不做修改。
- 不清理 `localStorage` 中的历史 `react-resizable-panels:*` 数据。
- 测试命令：`pnpm --filter web test`；类型检查：`pnpm --filter web typecheck`。

## 审查重点

- 浏览器环境已有旧 `localStorage` 布局：理性预期是完全忽略旧值并按默认尺寸渲染，测试需断言适配器不读写 `localStorage`。
- 同一 tab 内刷新页面：理性预期是保留用户拖拽后的宽度，因此实现不能退化为内存变量。
- SSR / 无 `window` 环境渲染：理性预期是不抛 `ReferenceError`，测试用 `vi.stubGlobal('window', undefined)` 覆盖。
- 写入后立刻读取：理性预期是拿到同一字符串，测试覆盖一次写入-读回闭环。

---

### 任务 1：布局存储适配器切换为 sessionStorage

**文件：**
- 修改：`apps/web/src/components/workspace/workspace-layout-storage.ts:1-20`
- 测试：`apps/web/src/components/workspace/workspace-layout-storage.test.ts:1-29`

**接口：**
- 使用：`LayoutStorage`（来自 `react-resizable-panels`），`getItem(key: string): string | null`、`setItem(key: string, value: string): void`
- 产出：`workspaceLayoutStorage: LayoutStorage`，导出名与签名不变，调用方继续 `import { workspaceLayoutStorage } from '@/components/workspace/workspace-layout-storage'`

- [ ] **步骤 1：编写失败测试**

把 `workspace-layout-storage.test.ts` 改为：

```ts
import { afterEach, describe, expect, it, vi } from 'vitest'

import { workspaceLayoutStorage } from './workspace-layout-storage'

afterEach(() => {
  vi.unstubAllGlobals()
  window.localStorage.clear()
  window.sessionStorage.clear()
})

describe('workspaceLayoutStorage', () => {
  it('reads and writes through sessionStorage', () => {
    workspaceLayoutStorage.setItem('probe', '1')

    expect(window.sessionStorage.getItem('probe')).toBe('1')
    expect(workspaceLayoutStorage.getItem('probe')).toBe('1')
  })

  it('does not touch localStorage', () => {
    workspaceLayoutStorage.setItem('probe', '1')

    expect(window.localStorage.getItem('probe')).toBeNull()
  })

  it('returns null for a missing key', () => {
    expect(workspaceLayoutStorage.getItem('missing')).toBeNull()
  })

  it('does not touch storage without a window (server render)', () => {
    vi.stubGlobal('window', undefined)

    expect(() => workspaceLayoutStorage.setItem('probe', '1')).not.toThrow()
    expect(workspaceLayoutStorage.getItem('probe')).toBeNull()
  })
})
```

- [ ] **步骤 2：运行测试，确认失败**

运行：`pnpm --filter web test src/components/workspace/workspace-layout-storage.test.ts`

预期：`reads and writes through sessionStorage` 与 `does not touch localStorage` 失败（当前实现写 `localStorage`），另外两条通过。

- [ ] **步骤 3：在 `apps/web/src/components/workspace/workspace-layout-storage.ts` 中把读写目标换成 `window.sessionStorage`**

保留文件头部注释与 SSR 守卫，仅替换 `localStorage` 为 `sessionStorage`，并把注释里的 `localStorage` 字样同步更新。

- [ ] **步骤 4：运行测试，确认通过**

运行：`pnpm --filter web test src/components/workspace/workspace-layout-storage.test.ts`

预期：4 个用例全部通过。

- [ ] **步骤 5：跑类型检查与 web 全量测试**

运行：`pnpm --filter web typecheck && pnpm --filter web test`

预期：均通过。

- [ ] **步骤 6：提交**

```bash
git add apps/web/src/components/workspace/workspace-layout-storage.ts \
  apps/web/src/components/workspace/workspace-layout-storage.test.ts \
  docs/superpowers/specs/2026-12-12-session-scoped-layout-memory-design.md \
  docs/superpowers/plans/2026-12-12-session-scoped-layout-memory.md
git commit -m "feat(web): 侧栏宽度记忆改为仅本次运行期间生效"
```
