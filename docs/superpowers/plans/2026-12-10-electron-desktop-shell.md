# Electron 桌面端外壳实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 新增 `apps/desktop` Electron 外壳：生产态拉起打包后的 Mastra 服务、用 `app://` 协议加载 `apps/web` 的静态导出产物，UI 侧仅做运行期地址注入，继续支持独立 Web 部署。

**Architecture:** 三个应用仍在一个 pnpm workspace 内。`apps/web` 的 agent 地址改为「运行期注入 → `NEXT_PUBLIC_MASTRA_URL` → `http://localhost:4111`」；`apps/agent` 的 CORS 白名单改为 `CORS_ORIGINS` 环境变量；`apps/desktop` 只消费两者的构建产物（`web/out`、`agent/.mastra/output`），不 import 它们的源码。

**Tech Stack:** Electron 45 + electron-builder 26 + esbuild 0.28（主进程打包）+ vitest 5；Next.js 16 静态导出；Mastra 1.87 内置服务（`ELECTRON_RUN_AS_NODE`）。

**Spec:** `docs/superpowers/specs/2026-12-10-electron-desktop-shell-design.md`

## Global Constraints

- 桌面端口首选 `14111`，顺序探测 `14111..14211`（span 100），全占用则报错退出。
- 页面 origin 固定为 `app://mastra-shell`，入口 `app://mastra-shell/index.html`。
- 桌面数据目录：`MASTRA_STORAGE_URL=file:<userData>/data/mastra.db`、`KNOWLEDGE_DOCS_DIR=<userData>/knowledge-docs`、日志 `<userData>/logs/agent.log`。
- CORS 默认值必须保持 `http://localhost:3000`（即现状），Web 端行为不变。
- 关闭最后一个窗口即 `app.quit()`，`before-quit` 终止 Agent 子进程；单实例锁 `requestSingleInstanceLock()`。
- `apps/web` 不得引入任何 Electron 依赖；`apps/desktop` 不得 import `apps/web` / `apps/agent` 的源码。
- 打包资源在 `Contents/Resources/{web,agent}`，必须在 asar 之外；运行时用 `process.resourcesPath` 解析。
- TypeScript 沿用根 `tsconfig.base.json`（`strict`、`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes`）。
- 失败处理只走 spec 授权的降级：仅桌面分支可关闭 `cacheComponents`/`partialPrefetching`；其余静态导出阻塞必须停下来回报。

## Review Focus

1. **端口全被占用**：用户期望一句明确错误（"14111-14210 均被占用"），而不是 10 秒后误报"Agent 启动失败"。→ Task 4 `pickPort` 测试。
2. **`settings.json` 是坏 JSON 或字段类型错**：用户期望应用照常启动并回落默认值、且配置文件不被覆盖。→ Task 5 `loadSettings`/`parseSettings` 测试。
3. **静态资源路径带 query、空格、中文**：知识文档文件名可能含中文，用户期望能正常取到而不是 404 或越权读盘。→ Task 6 `resolveStaticFile` 测试。
4. **关闭时 Agent 正在写 sqlite**：用户期望不留 WAL 锁、下次能启动；`SIGTERM` 后 3s 必须 `SIGKILL`。→ Task 8 `stopAgent` 测试。
5. **userData 目录不可写**：用户期望启动时报出具体路径，而不是白屏无窗口。→ Task 5 `ensureDataDirs` 测试。

---

### Task 1: Web 端运行期注入 Agent 地址

**Files:**
- Modify: `apps/web/lib/config.ts`
- Test: `apps/web/lib/config.test.ts`

**Interfaces:**
- Consumes: 无
- Produces: `MASTRA_URL: string`、`CHAT_ENDPOINT: string`（导出名不变）；读取全局 `window.__DESKTOP_CONFIG__?: { mastraUrl?: string }`

- [ ] **Step 1: 写失败测试**

```ts
// apps/web/lib/config.test.ts
import { afterEach, describe, expect, it, vi } from 'vitest'

async function loadConfig() {
  vi.resetModules()
  return import('./config')
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('config', () => {
  it('prefers the runtime injected desktop URL', async () => {
    vi.stubGlobal('__DESKTOP_CONFIG__', { mastraUrl: 'http://127.0.0.1:14111' })
    const { MASTRA_URL, CHAT_ENDPOINT } = await loadConfig()
    expect(MASTRA_URL).toBe('http://127.0.0.1:14111')
    expect(CHAT_ENDPOINT).toBe('http://127.0.0.1:14111/chat/personalAssistant')
  })

  it('falls back to NEXT_PUBLIC_MASTRA_URL when nothing is injected', async () => {
    vi.stubEnv('NEXT_PUBLIC_MASTRA_URL', 'https://agent.example.com')
    const { MASTRA_URL } = await loadConfig()
    expect(MASTRA_URL).toBe('https://agent.example.com')
  })

  it('falls back to localhost when nothing is configured', async () => {
    const { MASTRA_URL } = await loadConfig()
    expect(MASTRA_URL).toBe('http://localhost:4111')
  })

  it('ignores a blank injected URL', async () => {
    vi.stubGlobal('__DESKTOP_CONFIG__', { mastraUrl: '   ' })
    vi.stubEnv('NEXT_PUBLIC_MASTRA_URL', 'https://agent.example.com')
    const { MASTRA_URL } = await loadConfig()
    expect(MASTRA_URL).toBe('https://agent.example.com')
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter web test lib/config.test.ts`
Expected: FAIL（注入的 URL 未被读取，实际仍是 `http://localhost:4111`）

- [ ] **Step 3: 实现运行期解析**

`apps/web/lib/config.ts` 整体替换为：

```ts
declare global {
  interface Window {
    __DESKTOP_CONFIG__?: { mastraUrl?: string }
  }
}

const injected =
  typeof window !== 'undefined' ? window.__DESKTOP_CONFIG__?.mastraUrl : undefined

export const MASTRA_URL =
  injected !== undefined && injected.trim() !== ''
    ? injected
    : (process.env.NEXT_PUBLIC_MASTRA_URL ?? 'http://localhost:4111')

export const CHAT_ENDPOINT = `${MASTRA_URL.replace(/\/$/, '')}/chat/personalAssistant`
```

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm --filter web test lib/config.test.ts && pnpm --filter web test lib/api.test.ts`
Expected: 两个文件全部 PASS（`api.test.ts` 依赖 `MASTRA_URL` 的默认值，必须回归）

- [ ] **Step 5: 提交**

```bash
git add apps/web/lib/config.ts apps/web/lib/config.test.ts
git commit -m "feat(web): resolve mastra url from runtime injection"
```

---

### Task 2: 桌面静态导出构建分支

**Files:**
- Modify: `apps/web/next.config.ts`
- Modify: `apps/web/package.json`（新增 `build:desktop`）

**Interfaces:**
- Consumes: 无
- Produces: `apps/web/out/`（静态站点根，含 `index.html`），供 Task 10 打包

- [ ] **Step 1: 记录改动前的红**

Run: `DESKTOP_BUILD=1 pnpm --filter web build && test -d apps/web/out && echo OUT_EXISTS || echo NO_OUT`
Expected: `NO_OUT`（当前无导出分支，不产出 `out/`）

- [ ] **Step 2: 加桌面分支与脚本**

`apps/web/next.config.ts`：

```ts
import type { NextConfig } from 'next'

const desktop = process.env.DESKTOP_BUILD === '1'

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
  ...(desktop ? { output: 'export' as const, trailingSlash: true } : {}),
}

export default nextConfig
```

`apps/web/package.json` scripts 增加：`"build:desktop": "DESKTOP_BUILD=1 next build"`。

- [ ] **Step 3: 跑桌面构建，命中降级规则就按 spec 处理**

Run: `pnpm --filter web build:desktop && ls apps/web/out/index.html`
Expected: `apps/web/out/index.html` 存在。

若报错信息指向 `cacheComponents` / `partialPrefetching` 与 `output: export` 不兼容：把 `nextConfig` 改为 `...(desktop ? { output: 'export' as const, trailingSlash: true, cacheComponents: false, partialPrefetching: false } : {})` 后重跑。
若关闭这两项后仍失败：**停止本次任务**，把完整报错与回退 `next start` 方案的代价写给用户，等决定，不许自行改方案。

- [ ] **Step 4: 回归 Web 构建与类型检查**

Run: `pnpm --filter web build && pnpm --filter web typecheck`
Expected: 均成功，且未生成/依赖 `out/`

- [ ] **Step 5: 提交**

```bash
git add apps/web/next.config.ts apps/web/package.json
git commit -m "feat(web): add desktop static export build profile"
```

---

### Task 3: Agent CORS 白名单环境变量化

**Files:**
- Create: `apps/agent/src/mastra/cors.ts`
- Test: `apps/agent/src/mastra/cors.test.ts`
- Modify: `apps/agent/src/mastra/index.ts:11`（`WEB_ORIGIN`）、`server.cors`

**Interfaces:**
- Consumes: 无
- Produces: `resolveCorsOrigins(raw: string | undefined): string[]`

- [ ] **Step 1: 写失败测试**

```ts
// apps/agent/src/mastra/cors.test.ts
import { describe, expect, it } from 'vitest'

import { resolveCorsOrigins } from './cors'

describe('resolveCorsOrigins', () => {
  it('falls back to the web dev origin', () => {
    expect(resolveCorsOrigins(undefined)).toEqual(['http://localhost:3000'])
  })

  it('splits and trims a comma separated list', () => {
    expect(resolveCorsOrigins(' app://mastra-shell , http://localhost:3000 ')).toEqual([
      'app://mastra-shell',
      'http://localhost:3000',
    ])
  })

  it('treats blank values as unset', () => {
    expect(resolveCorsOrigins('  ,  ')).toEqual(['http://localhost:3000'])
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter agent test src/mastra/cors.test.ts`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现并接线**

`apps/agent/src/mastra/cors.ts`：

```ts
const DEFAULT_CORS_ORIGINS = ['http://localhost:3000']

export function resolveCorsOrigins(raw: string | undefined): string[] {
  const origins = (raw ?? '')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean)
  return origins.length > 0 ? origins : DEFAULT_CORS_ORIGINS
}
```

`apps/agent/src/mastra/index.ts`：删除 `const WEB_ORIGIN = 'http://localhost:3000'`，导入 `resolveCorsOrigins`，把 `cors: { origin: [WEB_ORIGIN] }` 改为 `cors: { origin: resolveCorsOrigins(process.env.CORS_ORIGINS) }`。

- [ ] **Step 4: 运行 Agent 全量测试**

Run: `pnpm --filter agent test`
Expected: 全部 PASS（含既有 `index.test.ts`）

- [ ] **Step 5: 提交**

```bash
git add apps/agent/src/mastra/cors.ts apps/agent/src/mastra/cors.test.ts apps/agent/src/mastra/index.ts
git commit -m "feat(agent): configure cors origins from environment"
```

---

### Task 4: `apps/desktop` 骨架与端口选择

**Files:**
- Create: `apps/desktop/package.json`
- Create: `apps/desktop/tsconfig.json`
- Create: `apps/desktop/vitest.config.ts`
- Create: `apps/desktop/electron/port.ts`
- Test: `apps/desktop/electron/port.test.ts`
- Modify: `pnpm-workspace.yaml`（`allowBuilds` 放行 `electron`）
- Modify: `.gitignore`（`apps/desktop/resources/`、`apps/desktop/release/`）

**Interfaces:**
- Produces: `pickPort(preferred: number, span: number): Promise<number>`（范围 `[preferred, preferred + span)`）

- [ ] **Step 1: 建骨架**

`apps/desktop/package.json`：

```json
{
  "name": "desktop",
  "private": true,
  "type": "module",
  "main": "dist/main.cjs",
  "scripts": {
    "build:main": "node scripts/build-main.mjs",
    "dev": "node scripts/build-main.mjs && DESKTOP_RENDERER_URL=http://localhost:3000 DESKTOP_MASTRA_URL=http://localhost:4111 electron .",
    "package": "node scripts/package-resources.mjs && node scripts/build-main.mjs && electron-builder --mac",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "devDependencies": {
    "@types/node": "^24.19.4",
    "electron": "^45.7.0",
    "electron-builder": "^26.18.0",
    "esbuild": "^0.28.2",
    "typescript": "^5",
    "vitest": "^5.1.2"
  }
}
```

`apps/desktop/tsconfig.json`：

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "types": ["node"],
    "noEmit": true
  },
  "include": ["electron/**/*.ts", "vitest.config.ts"]
}
```

`apps/desktop/vitest.config.ts`：

```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['electron/**/*.test.ts'],
    restoreMocks: true,
  },
})
```

`pnpm-workspace.yaml` 的 `allowBuilds` 增加 `electron: true`；`.gitignore` 追加：

```
apps/desktop/resources/
apps/desktop/release/
```

Run: `pnpm install`
Expected: 安装成功，Electron 二进制被下载（日志含 electron postinstall 执行）

- [ ] **Step 2: 写端口选择的失败测试**

```ts
// apps/desktop/electron/port.test.ts
import { createServer, type Server } from 'node:net'

import { afterEach, describe, expect, it } from 'vitest'

import { pickPort } from './port'

const servers: Server[] = []

function listen(port: number): Promise<Server> {
  const server = createServer()
  servers.push(server)
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve(server))
  })
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(server => new Promise<void>(resolve => server.close(() => resolve()))),
  )
})

describe('pickPort', () => {
  it('skips ports that are already in use', async () => {
    const base = await pickPort(14111, 100)
    await listen(base)
    const port = await pickPort(base, 5)
    expect(port).toBeGreaterThan(base)
    expect(port).toBeLessThan(base + 5)
  })

  it('rejects when the whole range is occupied', async () => {
    const base = await pickPort(14111, 100)
    await listen(base)
    await listen(base + 1)
    await listen(base + 2)
    await expect(pickPort(base, 3)).rejects.toThrow(/No free port/)
  })
})
```

- [ ] **Step 3: 运行测试确认失败**

Run: `pnpm --filter desktop test electron/port.test.ts`
Expected: FAIL（`./port` 不存在）

- [ ] **Step 4: 实现 `pickPort`**

`apps/desktop/electron/port.ts`：用 `node:net` 的 `createServer().listen(port, '127.0.0.1')` 逐个试监听，`'listening'` 即关闭并返回该端口，`error`（`EADDRINUSE`）则试下一个；循环结束 `throw new Error(\`No free port in range ${preferred}-${preferred + span - 1}\`)`。

- [ ] **Step 5: 运行测试确认通过**

Run: `pnpm --filter desktop test electron/port.test.ts`
Expected: PASS（2 个用例）

- [ ] **Step 6: 提交**

```bash
git add apps/desktop pnpm-workspace.yaml .gitignore pnpm-lock.yaml
git commit -m "feat(desktop): scaffold electron app with port selection"
```

---

### Task 5: 设置文件与 Agent 环境变量

**Files:**
- Create: `apps/desktop/electron/settings.ts`
- Test: `apps/desktop/electron/settings.test.ts`

**Interfaces:**
- Produces:
  - `type DesktopSettings = { openaiBaseUrl: string; openaiProviderName: string; openaiApiKey: string; modelId: string; deepseekApiKey: string }`
  - `DEFAULT_SETTINGS: DesktopSettings`
  - `parseSettings(raw: unknown): DesktopSettings`
  - `loadSettings(filePath: string): DesktopSettings`
  - `ensureDataDirs(userDataDir: string): void`
  - `buildAgentEnv(input: { settings: DesktopSettings; port: number; userDataDir: string; corsOrigins: string; env: NodeJS.ProcessEnv }): Record<string, string>`

- [ ] **Step 1: 写失败测试**

```ts
// apps/desktop/electron/settings.test.ts
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import {
  DEFAULT_SETTINGS,
  buildAgentEnv,
  ensureDataDirs,
  loadSettings,
  parseSettings,
} from './settings'

const dirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'desktop-settings-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('parseSettings', () => {
  it('fills defaults for missing fields', () => {
    expect(parseSettings({})).toEqual(DEFAULT_SETTINGS)
  })

  it('keeps valid fields and defaults mistyped ones', () => {
    const settings = parseSettings({ openaiApiKey: 'sk-x', modelId: 3 })
    expect(settings.openaiApiKey).toBe('sk-x')
    expect(settings.modelId).toBe(DEFAULT_SETTINGS.modelId)
  })
})

describe('loadSettings', () => {
  it('writes the template on first run', () => {
    const file = join(tempDir(), 'settings.json')
    expect(loadSettings(file)).toEqual(DEFAULT_SETTINGS)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(DEFAULT_SETTINGS)
  })

  it('returns defaults without overwriting a corrupt file', () => {
    const file = join(tempDir(), 'settings.json')
    writeFileSync(file, '{ not json')
    expect(loadSettings(file)).toEqual(DEFAULT_SETTINGS)
    expect(readFileSync(file, 'utf8')).toBe('{ not json')
  })
})

describe('ensureDataDirs', () => {
  it('creates data, knowledge-docs and logs directories', () => {
    const dir = tempDir()
    ensureDataDirs(dir)
    for (const name of ['data', 'knowledge-docs', 'logs']) {
      expect(statSync(join(dir, name)).isDirectory()).toBe(true)
    }
  })

  it('reports the path when the directory cannot be created', () => {
    const file = join(tempDir(), 'blocker')
    writeFileSync(file, '')
    expect(() => ensureDataDirs(join(file, 'sub'))).toThrow(/cannot create data directory/)
  })
})

describe('buildAgentEnv', () => {
  const settings = {
    ...DEFAULT_SETTINGS,
    openaiApiKey: 'sk-from-file',
    modelId: 'deepseek-chat',
    deepseekApiKey: 'ds-from-file',
  }

  it('maps settings to agent environment with absolute data paths', () => {
    const env = buildAgentEnv({
      settings,
      port: 14111,
      userDataDir: '/tmp/userdata',
      corsOrigins: 'app://mastra-shell',
      env: {},
    })
    expect(env.PORT).toBe('14111')
    expect(env.CORS_ORIGINS).toBe('app://mastra-shell')
    expect(env.MASTRA_STORAGE_URL).toBe('file:/tmp/userdata/data/mastra.db')
    expect(env.KNOWLEDGE_DOCS_DIR).toBe('/tmp/userdata/knowledge-docs')
    expect(env.OPENAI_API_KEY).toBe('sk-from-file')
    expect(env.MODEL_ID).toBe('deepseek-chat')
    expect(env.DEEPSEEK_API_KEY).toBe('ds-from-file')
  })

  it('lets process env override file settings', () => {
    const env = buildAgentEnv({
      settings,
      port: 14111,
      userDataDir: '/tmp/userdata',
      corsOrigins: 'app://mastra-shell',
      env: { OPENAI_API_KEY: 'sk-from-env', MODEL_ID: 'gpt-4o-mini' },
    })
    expect(env.OPENAI_API_KEY).toBe('sk-from-env')
    expect(env.MODEL_ID).toBe('gpt-4o-mini')
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter desktop test electron/settings.test.ts`
Expected: FAIL（`./settings` 不存在）

- [ ] **Step 3: 实现 `settings.ts`**

要点：`parseSettings` 逐字段 `typeof value === 'string'` 校验，不合格回落 `DEFAULT_SETTINGS` 的同名字段；`loadSettings` 文件不存在时 `mkdirSync(dirname)` + `writeFileSync(JSON.stringify(DEFAULT_SETTINGS, null, 2))`，JSON 解析失败或非对象时返回默认值且**不写回**；`ensureDataDirs` 创建 `data`/`knowledge-docs`/`logs`，捕获异常后 `throw new Error(\`cannot create data directory: ${target}: ${cause.message}\`)`；`buildAgentEnv` 中变量名映射为 `OPENAI_BASE_URL`/`OPENAI_PROVIDER_NAME`/`OPENAI_API_KEY`/`MODEL_ID`/`DEEPSEEK_API_KEY`，`env` 中同名且非空的字符串优先。

`ensureDataDirs` 需幂等（已存在的目录不报错）；失败时错误文案必须包含目标路径（模式 `cannot create data directory: <path>`），否则无法定位是哪个目录不可写。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm --filter desktop test electron/settings.test.ts`
Expected: PASS（7 个用例）

- [ ] **Step 5: 提交**

```bash
git add apps/desktop/electron/settings.ts apps/desktop/electron/settings.test.ts
git commit -m "feat(desktop): load settings and build agent environment"
```

---

### Task 6: `app://` 静态文件解析

**Files:**
- Create: `apps/desktop/electron/app-protocol.ts`
- Test: `apps/desktop/electron/app-protocol.test.ts`

**Interfaces:**
- Produces:
  - 常量 `APP_SCHEME = 'app'`、`APP_HOST = 'mastra-shell'`、`APP_ORIGIN = 'app://mastra-shell'`、`APP_ENTRY_URL = 'app://mastra-shell/index.html'`
  - `resolveStaticFile(rootDir: string, urlPathname: string): string | null`
  - `registerAppScheme(): void`（`registerSchemesAsPrivileged`，须在 `app.ready` 前调用）
  - `createAppProtocolHandler(rootDir: string): (request: Request) => Promise<Response>`

- [ ] **Step 1: 写失败测试**

```ts
// apps/desktop/electron/app-protocol.test.ts
import { describe, expect, it } from 'vitest'

import { resolveStaticFile } from './app-protocol'

const root = '/tmp/webroot'

describe('resolveStaticFile', () => {
  it('maps the root to index.html', () => {
    expect(resolveStaticFile(root, '/')).toBe('/tmp/webroot/index.html')
  })

  it('maps nested assets as-is', () => {
    expect(resolveStaticFile(root, '/_next/static/chunks/a.js')).toBe(
      '/tmp/webroot/_next/static/chunks/a.js',
    )
  })

  it('ignores query strings', () => {
    expect(resolveStaticFile(root, '/_next/static/chunks/a.js?v=1')).toBe(
      '/tmp/webroot/_next/static/chunks/a.js',
    )
  })

  it('decodes spaces and non-ascii file names', () => {
    expect(resolveStaticFile(root, '/%E7%AC%94%E8%AE%B0/%E6%96%87%E6%A1%A3.md')).toBe(
      '/tmp/webroot/笔记/文档.md',
    )
  })

  it('falls back to index.html for extension-less paths', () => {
    expect(resolveStaticFile(root, '/some/route')).toBe('/tmp/webroot/index.html')
  })

  it('rejects traversal attempts', () => {
    expect(resolveStaticFile(root, '/../secret.txt')).toBeNull()
    expect(resolveStaticFile(root, '/%2e%2e/secret.txt')).toBeNull()
    expect(resolveStaticFile(root, '/a/../../secret.txt')).toBeNull()
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter desktop test electron/app-protocol.test.ts`
Expected: FAIL（`./app-protocol` 不存在）

- [ ] **Step 3: 实现 `resolveStaticFile` 与协议注册**

要点：先去掉 `?`/`#` 之后的片段，`decodeURIComponent` 失败返回 `null`；`path.posix.normalize` 后 `resolve(rootDir, ...)`；最终路径必须满足 `resolved === rootDir || resolved.startsWith(rootDir + sep)`，否则 `null`；`basename` 不含 `.` 时返回 `join(rootDir, 'index.html')`。`createAppProtocolHandler` 对 `null` 返回 `new Response('Not found', { status: 404 })`，命中则 `readFile` 并带 `Content-Type`。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm --filter desktop test electron/app-protocol.test.ts`
Expected: PASS（6 个用例）

- [ ] **Step 5: 提交**

```bash
git add apps/desktop/electron/app-protocol.ts apps/desktop/electron/app-protocol.test.ts
git commit -m "feat(desktop): serve exported ui over app protocol"
```

---

### Task 7: 外链与导航决策

**Files:**
- Create: `apps/desktop/electron/navigation.ts`
- Test: `apps/desktop/electron/navigation.test.ts`

**Interfaces:**
- Produces: `decideNavigation(rawUrl: string, allowedOrigins: readonly string[]): 'allow' | 'external' | 'block'`；`installNavigationGuards(win: BrowserWindow, allowedOrigins: readonly string[]): void`

- [ ] **Step 1: 写失败测试**

```ts
// apps/desktop/electron/navigation.test.ts
import { describe, expect, it } from 'vitest'

import { decideNavigation } from './navigation'

const origins = ['app://mastra-shell', 'http://localhost:3000']

describe('decideNavigation', () => {
  it('allows the shell origin', () => {
    expect(decideNavigation('app://mastra-shell/index.html', origins)).toBe('allow')
  })

  it('allows the dev renderer origin', () => {
    expect(decideNavigation('http://localhost:3000/', origins)).toBe('allow')
  })

  it('sends web links to the system browser', () => {
    expect(decideNavigation('https://example.com/post', origins)).toBe('external')
  })

  it('blocks other schemes', () => {
    expect(decideNavigation('javascript:alert(1)', origins)).toBe('block')
    expect(decideNavigation('file:///etc/passwd', origins)).toBe('block')
    expect(decideNavigation('app://other-host/index.html', origins)).toBe('block')
  })

  it('blocks malformed urls', () => {
    expect(decideNavigation('not a url', origins)).toBe('block')
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter desktop test electron/navigation.test.ts`
Expected: FAIL（`./navigation` 不存在）

- [ ] **Step 3: 实现**

要点：`new URL(rawUrl)` 抛错返回 `'block'`；`allowedOrigins.includes(url.origin)` → `'allow'`；`url.protocol` 为 `http:`/`https:` → `'external'`；其余 `'block'`。`installNavigationGuards` 里 `webContents.on('will-navigate')` 与 `setWindowOpenHandler` 都调用该函数：`'external'` 走 `shell.openExternal` 并 `preventDefault()`，`'block'` 直接 `preventDefault()`，`'allow'` 放行。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm --filter desktop test electron/navigation.test.ts`
Expected: PASS（5 个用例）

- [ ] **Step 5: 提交**

```bash
git add apps/desktop/electron/navigation.ts apps/desktop/electron/navigation.test.ts
git commit -m "feat(desktop): route external links to the system browser"
```

---

### Task 8: Agent 子进程管理

**Files:**
- Create: `apps/desktop/electron/agent-process.ts`
- Test: `apps/desktop/electron/agent-process.test.ts`

**Interfaces:**
- Produces:
  - `waitForPort(port: number, timeoutMs: number): Promise<void>`（失败抛 `Agent server did not start on port <port> within <ms>ms`）
  - `stopAgent(child: Pick<ChildProcess, 'kill' | 'once'>, graceMs: number): Promise<void>`
  - `startAgent(options: { execPath: string; entry: string; cwd: string; env: Record<string, string>; logPath: string }): AgentChild`，`AgentChild = { child: ChildProcess; stop: () => Promise<void> }`

- [ ] **Step 1: 写失败测试**

```ts
// apps/desktop/electron/agent-process.test.ts
import { EventEmitter } from 'node:events'
import { createServer, type Server } from 'node:net'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { pickPort } from './port'
import { stopAgent, waitForPort } from './agent-process'

const servers: Server[] = []

type StoppableChild = Parameters<typeof stopAgent>[0]
type FakeChild = EventEmitter & { kill: ReturnType<typeof vi.fn> }

function fakeChild(): FakeChild {
  return Object.assign(new EventEmitter(), { kill: vi.fn() })
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(server => new Promise<void>(resolve => server.close(() => resolve()))),
  )
  vi.useRealTimers()
})

describe('waitForPort', () => {
  it('resolves once the port accepts connections', async () => {
    const port = await pickPort(14111, 100)
    const server = createServer()
    servers.push(server)
    await new Promise<void>(resolve => server.listen(port, '127.0.0.1', () => resolve()))

    await expect(waitForPort(port, 1000)).resolves.toBeUndefined()
  })

  it('rejects when nothing listens in time', async () => {
    const port = await pickPort(14111, 100)
    await expect(waitForPort(port, 200)).rejects.toThrow(/did not start/)
  })
})

describe('stopAgent', () => {
  it('sends SIGTERM and resolves when the child exits', async () => {
    const child = fakeChild()
    const stopping = stopAgent(child as unknown as StoppableChild, 3000)
    child.emit('exit')
    await expect(stopping).resolves.toBeUndefined()
    expect(child.kill).toHaveBeenCalledWith('SIGTERM')
    expect(child.kill).toHaveBeenCalledTimes(1)
  })

  it('escalates to SIGKILL after the grace period', async () => {
    vi.useFakeTimers()
    const child = fakeChild()
    const stopping = stopAgent(child as unknown as StoppableChild, 3000)
    await vi.advanceTimersByTimeAsync(3000)
    await expect(stopping).resolves.toBeUndefined()
    expect(child.kill).toHaveBeenNthCalledWith(1, 'SIGTERM')
    expect(child.kill).toHaveBeenNthCalledWith(2, 'SIGKILL')
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter desktop test electron/agent-process.test.ts`
Expected: FAIL（`./agent-process` 不存在）

- [ ] **Step 3: 实现**

要点：`waitForPort` 用 `setInterval`（100ms）尝试 `net.connect`，`connect` 成功即清理并 resolve，超过 `timeoutMs` 清理并 reject；`stopAgent` 若 `child.exitCode !== null` 直接 resolve，否则 `kill('SIGTERM')` 并在 `exit`/`close` 事件或 `graceMs` 到期（到期先 `kill('SIGKILL')`）resolve；`startAgent` 用 `spawn(execPath, [entry], { cwd, env: { ...env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['ignore', 'pipe', 'pipe'] })`，把 stdout/stderr 追加写入 `logPath`，返回 `{ child, stop: () => stopAgent(child, 3000) }`。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm --filter desktop test electron/agent-process.test.ts`
Expected: PASS（4 个用例）

- [ ] **Step 5: 提交**

```bash
git add apps/desktop/electron/agent-process.ts apps/desktop/electron/agent-process.test.ts
git commit -m "feat(desktop): manage the bundled agent process"
```

---

### Task 9: 主进程、preload 与开发启动

**Files:**
- Create: `apps/desktop/electron/main.ts`
- Create: `apps/desktop/electron/preload.ts`
- Create: `apps/desktop/scripts/build-main.mjs`
- Modify: root `package.json`（`dev:desktop`、`package:desktop`、devDeps `concurrently`/`wait-on`）

**Interfaces:**
- Consumes: Task 4-8 的全部导出；`APP_ENTRY_URL`/`APP_ORIGIN`/`resolveStaticFile`、`pickPort`、`loadSettings`/`buildAgentEnv`/`ensureDataDirs`、`startAgent`/`waitForPort`、`installNavigationGuards`
- Produces: 全局 `window.__DESKTOP_CONFIG__`（`{ mastraUrl: string }`）

- [ ] **Step 1: 写 esbuild 构建脚本**

`apps/desktop/scripts/build-main.mjs`：用 `esbuild` 的 JS API 打包两次——`electron/main.ts` → `dist/main.cjs`、`electron/preload.ts` → `dist/preload.cjs`，参数统一 `platform: 'node'`、`format: 'cjs'`、`target: 'node22'`、`external: ['electron']`、`bundle: true`、`sourcemap: true`。

- [ ] **Step 2: 实现 preload**

从 `process.argv` 读取 `--mastra-url=<url>`，`contextBridge.exposeInMainWorld('__DESKTOP_CONFIG__', { mastraUrl })`；参数缺失时不暴露（Web 端与异常路径都回落到环境变量）。

- [ ] **Step 3: 实现 main**

按顺序：

1. `registerAppScheme()`（必须在 `app.whenReady()` 之前）。
2. 单实例锁：`if (!app.requestSingleInstanceLock()) app.quit()`；`second-instance` 时聚焦已有窗口。
3. `resolveRoots()`：`app.isPackaged` 时 `join(process.resourcesPath, 'web' | 'agent')`，否则 `join(app.getAppPath(), 'resources', 'web' | 'agent')`。
4. 开发态（`process.env.DESKTOP_RENDERER_URL` 存在）：不 spawn Agent，`mastraUrl = DESKTOP_MASTRA_URL ?? 'http://localhost:4111'`，窗口加载该 URL，并把它自身 origin 加进允许导航列表。
5. 生产态：`ensureDataDirs(userDataDir)` → `loadSettings(join(userDataDir,'settings.json'))` → 若 `settings.openaiApiKey.trim() === ''` 弹 `dialog.showMessageBox`（按钮 `['打开配置文件','退出']`，选前者 `shell.openPath(configPath)`）→ `pickPort(14111, 100)` → `startAgent({ execPath: process.execPath, entry: join(agentRoot,'server','index.mjs'), cwd: agentRoot, env: buildAgentEnv({...}), logPath })` → `waitForPort(port, 10000)` → `protocol.handle(APP_SCHEME, createAppProtocolHandler(webRoot))` → 建窗加载 `APP_ENTRY_URL`。
6. 窗口：`webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, additionalArguments: [\`--mastra-url=${mastraUrl}\`] }`；`installNavigationGuards(win, [APP_ORIGIN])`。
7. 菜单：`重新加载`、`打开配置文件`、`重启 Agent 服务`（stop 后重新 spawn 并 `webContents.reload()`）、`打开数据目录`。
8. 生命周期：`window-all-closed` → `app.quit()`；`before-quit` 里 `await agent?.stop()`；Agent 早退（`child.once('exit')` 且非主动停止）时弹错误框并给出日志路径。

- [ ] **Step 4: 加根脚本**

根 `package.json`：

```json
"dev:desktop": "dotenv -e .env -- concurrently -k -n agent,web,shell -c blue,green,magenta \"pnpm --filter agent dev\" \"pnpm --filter web dev\" \"wait-on tcp:127.0.0.1:3000 tcp:127.0.0.1:4111 && pnpm --filter desktop dev\"",
"package:desktop": "pnpm --filter desktop package"
```

devDependencies 增加 `concurrently: ^10.1.0`、`wait-on: ^9.5.1`，执行 `pnpm install`。

- [ ] **Step 5: 类型检查与单测**

Run: `pnpm --filter desktop typecheck && pnpm --filter desktop test`
Expected: 均通过

- [ ] **Step 6: 开发态冒烟**

Run: `pnpm dev:desktop`
Expected: 三个进程起来后弹出 Electron 窗口，加载 `http://localhost:3000`，对话可正常发送；关闭窗口后 `agent`/`web` 仍由 concurrently 管理（Ctrl+C 结束）。

- [ ] **Step 7: 提交**

```bash
git add apps/desktop/electron/main.ts apps/desktop/electron/preload.ts apps/desktop/scripts/build-main.mjs package.json pnpm-lock.yaml
git commit -m "feat(desktop): wire electron shell with bundled agent"
```

---

### Task 10: 打包资源与 electron-builder

**Files:**
- Create: `apps/desktop/scripts/package-resources.mjs`
- Create: `apps/desktop/electron-builder.yml`
- Modify: `apps/desktop/package.json`（如需）

**Interfaces:**
- Consumes: `apps/web/out`（Task 2）、`apps/agent/.mastra/output`（既有）
- Produces: `apps/desktop/resources/{web,agent}`、`apps/desktop/release/`

- [ ] **Step 1: 写资源准备脚本**

`package-resources.mjs` 依次：

1. 清空 `apps/desktop/resources`。
2. `execSync('pnpm --filter web build:desktop', { cwd: repoRoot, stdio: 'inherit' })`，复制 `apps/web/out` → `resources/web`。
3. `execSync('pnpm --filter agent build', { cwd: repoRoot, stdio: 'inherit' })`。
4. `execSync('pnpm --filter agent deploy --prod --legacy <abs resources/agent>', { cwd: repoRoot, stdio: 'inherit' })`。
5. 复制 `apps/agent/.mastra/output` → `resources/agent/server`（保证裸 import 从 `resources/agent/node_modules` 解析）。

若第 4 步失败：改在 `resources/agent` 内写最小 `package.json`（复制 `apps/agent/package.json` 的 `dependencies`）后执行 `pnpm install --prod --ignore-scripts`，再继续第 5 步；不要跳过。

- [ ] **Step 2: 写 electron-builder 配置**

```yaml
appId: com.example.mastra-demo
productName: Mastra Demo
directories:
  output: release
files:
  - dist/**
  - package.json
extraResources:
  - from: resources/web
    to: web
  - from: resources/agent
    to: agent
asar: true
mac:
  category: public.app-category.productivity
  identity: null
  target:
    - dmg
    - dir
```

- [ ] **Step 3: 打包**

Run: `pnpm package:desktop`
Expected: 产出 `apps/desktop/release/mac-arm64/Mastra Demo.app`；`Contents/Resources/web/index.html`、`Contents/Resources/agent/server/index.mjs`、`Contents/Resources/agent/node_modules` 均存在

- [ ] **Step 4: 打包产物冒烟**

手动：双击 `.app` → 首启提示配置（无 key）→ 打开配置文件填 `openaiApiKey`（DeepSeek key 若走兼容接口则填在该字段）→ 菜单「重启 Agent 服务」→ 发送一条消息应有流式回复；确认 `~/Library/Application Support/<appId>/data/mastra.db` 生成。
Expected: 窗口正常、对话可用、无白屏；失败时看 `<userData>/logs/agent.log`

- [ ] **Step 5: 提交**

```bash
git add apps/desktop/scripts/package-resources.mjs apps/desktop/electron-builder.yml
git commit -m "build(desktop): package web export and agent runtime"
```

---

### Task 11: 全量回归与验收

**Files:**
- Modify: `docs/superpowers/specs/2026-12-10-electron-desktop-shell-design.md`（如实现中命中降级规则，补记实际选择）

- [ ] **Step 1: 三端测试与类型检查**

Run: `pnpm test && pnpm typecheck && pnpm --filter web lint`
Expected: 全部通过

- [ ] **Step 2: Web 端回归**

Run: `pnpm dev:agent` + `pnpm dev:web`（两个终端）
Expected: 页面正常、对话可用；`pnpm build` 成功

- [ ] **Step 3: 验收清单逐条确认**

1. `pnpm dev:desktop` 窗口可用、流式输出正常、会话分页正常。
2. 打包双击可用，首启引导出现，填 key 后重启服务可对话。
3. 重启应用后会话与知识文档仍在 `userData`。
4. 关闭主窗口后应用退出，`ps aux | grep -c '[i]ndex.mjs'` 为 0，端口可重新监听。
5. 回答中的外链在系统浏览器打开，应用窗口不导航、不弹新窗口。
6. `pnpm dev:web`/`pnpm dev:agent`/`pnpm build` 与改动前一致。

- [ ] **Step 4: 提交**

```bash
git add -A docs/superpowers
git commit -m "docs: record electron shell implementation notes"
```
