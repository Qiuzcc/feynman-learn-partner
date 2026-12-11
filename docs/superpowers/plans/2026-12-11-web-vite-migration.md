# Web 端 Next.js → Vite 迁移 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task（本项目规则指定 Inline Execution）。Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `apps/web` 从 Next.js 16 迁到 Vite + 现有 react-router，去掉双路由与无收益的服务端运行时，保持 UI 行为、测试与桌面产物契约不变。

**Architecture:** Next 的文件路由本来就被 `components/app/app-shell.tsx` 里的 HashRouter 绕过，渲染树 100% 是客户端组件。迁移后 `index.html` + `main.tsx` 作为唯一入口，`app.tsx` 承载 ThemeProvider + AppShell，路由仍由 react-router 负责。产物目录保持 `apps/web/out`，桌面端 `package-resources.mjs` 与 `app-protocol.ts` 零改动。

**Tech Stack:** Vite 8.4.2、@vitejs/plugin-react 6.3.1、@tailwindcss/vite 4.3.3、@fontsource-variable/geist 5.3.1、typescript-eslint 8.75.0、eslint-plugin-react-hooks 7.1.1、eslint-plugin-react-refresh 0.5.8、vitest 5（不变）。

**Spec:** 本计划即规格（来源：会话中确认的 B 方案 + 三项决策）。

## Global Constraints

- 产物目录必须是 `apps/web/out`（desktop 只读该目录，禁止改 desktop 源码）。
- dev/preview 端口必须是 `3000` 且 `strictPort: true`（`pnpm dev:desktop` 用 `wait-on tcp:127.0.0.1:3000`，desktop dev 用 `DESKTOP_RENDERER_URL=http://localhost:3000`）。
- `base: './'`（`app://mastra-shell/index.html` 下相对资源路径才可解析）。
- 客户端环境变量统一 `VITE_` 前缀：`VITE_MASTRA_URL`、`VITE_DESKTOP_BUILD`；构建期开关沿用 `DESKTOP_BUILD=1`。
- 运行期注入优先级不变：`window.__DESKTOP_CONFIG__?.mastraUrl` > `VITE_MASTRA_URL` > `http://localhost:4111`。
- 不引入 `StrictMode`（避免 effect 双调用改变 runtime 注册/草稿会话行为）。
- 每个 task 一次 commit；验证链 `pnpm --filter web test && pnpm --filter web typecheck && pnpm --filter web lint`，lint 以 0 errors 为通过（存量 warning 允许）。
- 禁止把 `.env` 中的密钥写入任何提交内容或文档。

## Review Focus

1. **桌面 `app://` 下资源 404**：`base` 不是 `./` 时 `/assets/*` 会解析失败 → Task 5 用 `build:desktop` 产物 + `resolveStaticFile` 断言。
2. **`import.meta.env` 在 vitest 中读不到**：`vi.stubEnv` 必须同时作用于 `import.meta.env` → Task 2 的 `config.test.ts` 全绿即证明。
3. **`'use client'` 指令在 bundler 下产生 warning/报错**：48 个文件残留 → Task 3 全量移除并以 build 输出无 directive 警告验证。
4. **Tailwind `@source` 相对路径失效**：`globals.css` 从 `app/` 移到根后 `../node_modules` 会指错 → Task 2 改为 `./node_modules` 并以 build 产物含 streamdown 类名验证。
5. **字体变量断链**：`@theme inline` 里 `--font-sans: var(--font-sans)` 原依赖 next/font 注入 → Task 2 改为字面量字体栈，避免全站回退默认字体。

---

### Task 1: 基线提交（assistant 移动）

**Files:**
- 已在工作区：`apps/web/components/chat/assistant{,.test,.slash.test}.tsx`（新增）、`apps/web/app/assistant*`（删除）、5 个引用方修改

**Interfaces:**
- Produces: `@/components/chat/assistant` 导出 `Assistant`、`AssistantProps`（后续 task 的 import 基线）

- [ ] **Step 1: 确认工作区改动范围**

Run: `git status --short`
Expected: 仅 assistant 移动相关的 3 删 + 3 新增 + 5 修改，无其他文件。

- [ ] **Step 2: 跑验证链**

Run: `pnpm --filter web test && pnpm --filter web typecheck && pnpm --filter web lint`
Expected: 38 files / 292 tests 通过；typecheck 无输出错误；lint 0 errors。

- [ ] **Step 3: Commit**

```bash
git add apps/web/app apps/web/components
git commit -m "refactor(web): Assistant 组件从 app/ 移到 components/chat/ 并更新引用"
```

---

### Task 2: Vite 入口与构建切换（含 env 迁移）

**Files:**
- Create: `apps/web/vite.config.ts`、`apps/web/index.html`、`apps/web/main.tsx`、`apps/web/app.tsx`、`apps/web/app.test.tsx`、`apps/web/globals.css`
- Modify: `apps/web/package.json`、`apps/web/tsconfig.json`、`apps/web/lib/config.ts`、`apps/web/lib/config.test.ts`、`.env`、`.env.example`
- Delete: `apps/web/app/`（layout.tsx、page.tsx、page.test.tsx、globals.css）、`apps/web/next.config.ts`、`apps/web/next-env.d.ts`、`apps/web/AGENTS.md`

**Interfaces:**
- Consumes: `@/components/app/app-shell` 的 `AppShell`；`@/components/theme/theme-provider` 的 `ThemeProvider`
- Produces: `apps/web/app.tsx` 导出 `App(): JSX.Element`（ThemeProvider 包 AppShell）；`lib/config.ts` 继续导出 `MASTRA_URL`、`CHAT_ENDPOINT`、`IS_DESKTOP`（签名不变，取值来源改为 `import.meta.env.VITE_*`）

- [ ] **Step 1: 安装依赖**

Run: `pnpm --filter web add -D vite@^8.4.2 @vitejs/plugin-react@^6.3.1 @tailwindcss/vite@4.3.3 && pnpm --filter web add @fontsource-variable/geist@^5.3.1`
Expected: 安装成功；`pnpm-workspace.yaml` 的 `allowBuilds` 若拦截新原生包，按提示补放行项。

- [ ] **Step 2: 写 `vite.config.ts`**

要点（签名与值已定，无需再决策）：`base: './'`；`envDir` 指向仓库根（`new URL('../../', import.meta.url)`）；`plugins: [react(), tailwindcss()]`；`resolve.alias` 的 `@` 指向 web 根；`server`/`preview` 端口 3000 + strictPort；`build.outDir: 'out'` + `emptyOutDir: true`；`define` 把 `import.meta.env.VITE_DESKTOP_BUILD` 定义为 `process.env.DESKTOP_BUILD === '1' ? '1' : ''`。

- [ ] **Step 3: 写入口三件套**

`index.html`：`<html lang="en" class="font-sans">`、`<div id="root">`、`<script type="module" src="/main.tsx">`，title 用真实产品名（不再是 `Create Next App`）。
`main.tsx`：依次 import `@fontsource-variable/geist`、`./globals.css`、`./app`，`createRoot(document.getElementById('root')!).render(<App />)`，**不包 StrictMode**。
`app.tsx`：`export function App()` 返回 `<ThemeProvider><AppShell /></ThemeProvider>`。

- [ ] **Step 4: 迁移 globals.css**

把 `app/globals.css` 移到 `apps/web/globals.css`；5 条 `@source "../node_modules/..."` 改为 `"./node_modules/..."`；`@theme inline` 中 `--font-sans: var(--font-sans)` 改为 `--font-sans: 'Geist Variable', ui-sans-serif, system-ui, sans-serif`（`--font-heading: var(--font-sans)` 保留）。

- [ ] **Step 5: 迁移 env**

`lib/config.ts`：回落值改读 `import.meta.env.VITE_MASTRA_URL`，`IS_DESKTOP` 改读 `import.meta.env.VITE_DESKTOP_BUILD === '1'`；运行期注入分支与 `CHAT_ENDPOINT` 拼接逻辑不变。
`lib/config.test.ts`：两处 `vi.stubEnv('NEXT_PUBLIC_MASTRA_URL', ...)` → `VITE_MASTRA_URL`，一处 `NEXT_PUBLIC_DESKTOP_BUILD` → `VITE_DESKTOP_BUILD`，用例名同步；断言值不变。
`.env` 与 `.env.example`：仅把 `NEXT_PUBLIC_MASTRA_URL` 行改名为 `VITE_MASTRA_URL`（值不变，不动其他行）。

- [ ] **Step 6: 改 scripts 与 tsconfig**

`package.json`：`dev` → `vite`；`build` → `vite build`；`build:desktop` → `DESKTOP_BUILD=1 vite build`；`start` → `vite preview`；`typecheck` → `tsc --noEmit`；`test`/`lint` 不变。移除 `next`、`eslint-config-next`、`@tailwindcss/turbopack` 依赖（eslint 相关在 Task 4 补齐，本 task 先保留旧 eslint 依赖以免 lint 断链）。
`tsconfig.json`：删 `plugins: [{ name: 'next' }]`、include 里的 `next-env.d.ts` 与 `.next/**` 两项；加 `"types": ["vite/client"]`；exclude 补 `out`、`dist`。

- [ ] **Step 7: 删除 Next 专属文件**

删 `apps/web/app/` 整个目录、`next.config.ts`、`next-env.d.ts`、`AGENTS.md`（后者是 next dev 自动生成的 Next 规则文件，留着会误导）。

- [ ] **Step 8: 入口测试替代 page.test.tsx**

`app.test.tsx`：沿用原 `page.test.tsx` 的写法——`vi.mock('@/components/app/app-shell', () => ({ AppShell: () => <div>App shell</div> }))`，`render(<App />)`，断言 `await screen.findByText('App shell')` 在文档中。

- [ ] **Step 9: 验证**

Run: `pnpm --filter web test && pnpm --filter web typecheck && pnpm --filter web build`
Expected: 38 files / 292 tests 通过（`app.test.tsx` 顶替 `page.test.tsx`）；typecheck 通过；build 产出 `apps/web/out/index.html` 与 `out/assets/*`。

- [ ] **Step 10: Commit**

```bash
git add apps/web .env.example
git commit -m "refactor(web): 用 Vite 入口替换 Next.js app 路由并迁移 VITE_ 环境变量"
```

---

### Task 3: 移除 RSC 指令

**Files:**
- Modify: `apps/web/components/**`、`apps/web/hooks/**`、`apps/web/lib/**` 中所有以 `'use client'` 开头的文件（当前 48 个）

**Interfaces:**
- Consumes: Task 2 的 Vite 构建
- Produces: 无指令残留的纯客户端源码（导出签名全部不变）

- [ ] **Step 1: 统计残留**

Run: `grep -rl "^'use client'" apps/web/components apps/web/hooks apps/web/lib | wc -l`
Expected: 48（迁移前基线）。

- [ ] **Step 2: 批量移除首行指令**

用一次性 Node 脚本遍历上述三个目录的 `.ts/.tsx`，仅当文件以 `'use client'\n` 开头时删除该行及其后一个空行；其余内容逐字节保留。脚本执行后删除脚本本身。

- [ ] **Step 3: 验证无残留且行为不变**

Run: `grep -rl "use client" apps/web/components apps/web/hooks apps/web/lib | wc -l` → 0
Run: `pnpm --filter web test && pnpm --filter web typecheck && pnpm --filter web build`
Expected: 292 tests 通过；build 输出不含 `Module level directives` 警告。

- [ ] **Step 4: Commit**

```bash
git add apps/web/components apps/web/hooks apps/web/lib
git commit -m "refactor(web): 移除 Vite 下无意义的 use client 指令"
```

---

### Task 4: ESLint 脱离 eslint-config-next（已合并进 Task 2）

> **执行期裁定**：`eslint-config-next/dist/parser.js` 直接 `require('next')`，Task 2 移除 `next` 后 lint 立即断链（实测 exit 2）。为保证每个 task 以全绿收尾，本 task 的全部内容（lint 依赖替换、flat config 重写、`.gitignore`/`.prettierignore` 清理）已提前在 Task 2 执行并提交（`80be3bf`）。本 task 不再单独执行。
>
> 实际落地与计划的差异：`react-refresh/only-export-components` 与本项目「context/常量/类型与组件同文件」约定冲突（21 处 error），已关闭该规则；`eslint-plugin-react-hooks@7` 的 flat 预设在 `configs.flat['recommended-latest']` 而非 `configs['recommended-latest']`；`.next/**` 必须保留在 globalIgnores（旧产物仍在磁盘）。最终 lint：0 errors / 2 warnings。

**Files:**
- Modify: `apps/web/eslint.config.mjs`、`apps/web/package.json`、`apps/web/.gitignore`、`.prettierignore`

**Interfaces:**
- Consumes: Task 2/3 的源码
- Produces: `pnpm --filter web lint` 可独立运行，0 errors

- [ ] **Step 1: 安装 lint 依赖并移除 Next 预设**

Run: `pnpm --filter web add -D typescript-eslint@^8.75.0 eslint-plugin-react-hooks@^7.1.1 eslint-plugin-react-refresh@^0.5.8 globals && pnpm --filter web remove eslint-config-next @tailwindcss/turbopack`
Expected: 安装/移除成功（`next` 已在 Task 2 移除）。

- [ ] **Step 2: 重写 flat config**

组合：`@eslint/js` recommended + `typescript-eslint` recommended + `react-hooks` recommended + `react-refresh` 的 `allowConstantExport`；`globalIgnores(['out/**', 'dist/**', 'coverage/**'])`；对 `**/*.{ts,tsx}` 设 browser globals，对 `*.config.*`/`vitest.setup.ts` 设 node globals。
规则覆写（保住既有基线）：`@typescript-eslint/no-unused-vars` 设 `warn` 且 `argsIgnorePattern/varsIgnorePattern/caughtErrorsIgnorePattern: '^_'`；`react-hooks/incompatible-library` 设 `warn`（TanStack Virtual 已知限制，代码里有注释说明）。

- [ ] **Step 3: 清理忽略文件**

`apps/web/.gitignore`：`# next.js` 段改为构建产物语义，保留 `/out/`、新增 `/dist/`，删 `next-env.d.ts` 行。
根 `.prettierignore`：删 `.next`、`next-env.d.ts` 两行（`dist`、`out` 保留）。

- [ ] **Step 4: 验证**

Run: `pnpm --filter web lint && pnpm --filter web test && pnpm --filter web typecheck && pnpm format:check`
Expected: lint 0 errors（warning 数量允许少于原 5 个）；测试与类型全绿；格式检查通过。

- [ ] **Step 5: Commit**

```bash
git add apps/web/eslint.config.mjs apps/web/package.json apps/web/.gitignore .prettierignore pnpm-lock.yaml pnpm-workspace.yaml
git commit -m "chore(web): ESLint 改用 typescript-eslint 与 react-hooks 预设"
```

---

### Task 5: 桌面产物契约与运行期冒烟

**Files:**
- Modify: `apps/web/README` 类说明（若无则不新建）；仅在契约不符时修 `apps/web/vite.config.ts`
- Test: `apps/desktop/electron/app-protocol.test.ts`（既有，不改）

**Interfaces:**
- Consumes: `pnpm --filter web build:desktop` 产出的 `apps/web/out`
- Produces: 与 `resolveStaticFile(rootDir, pathname)` 兼容的静态产物（`/` → `index.html`，`/assets/*` 直读）

- [ ] **Step 1: 桌面构建**

Run: `pnpm --filter web build:desktop`
Expected: `apps/web/out/index.html` 存在，资源引用为相对路径 `./assets/...`；产物内不含 `_next` 目录。

- [ ] **Step 2: 断言产物契约**

Run: `pnpm --filter desktop test`
Expected: 既有 app-protocol/port/settings 等测试全绿（证明静态服务解析规则未变）。
另检查 `out/index.html` 中 `src`/`href` 均以 `./` 开头，且 `grep -c "VITE_DESKTOP_BUILD\|IS_DESKTOP" out/assets/*.js` 能命中桌面分支常量（证明 define 生效）。

- [ ] **Step 3: 浏览器冒烟（dev）**

Run: `pnpm dev:web`（后台），随后用浏览器打开 `http://localhost:3000`。
Expected: 左侧会话边栏 + 右侧对话区渲染；切换 `#/knowledge` 路由正常；主题切换生效；控制台无红色报错；Geist 字体生效（`getComputedStyle(document.documentElement).fontFamily` 含 `Geist Variable`）。

- [ ] **Step 4: 全量验证链**

Run: `pnpm test && pnpm typecheck && pnpm --filter web lint && pnpm format:check`
Expected: agent / web / desktop 三端测试全绿，typecheck 全绿，lint 0 errors，格式通过。

- [ ] **Step 5: Commit（若 Step 1-3 产生修正）**

```bash
git add -A apps/web
git commit -m "fix(web): 修正 Vite 产物以符合桌面 app:// 静态服务契约"
```

无修正则本 task 不产生 commit，仅在计划中记录验证证据。