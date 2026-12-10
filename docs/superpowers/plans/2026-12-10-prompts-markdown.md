# 静态系统提示词 Markdown 化 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 Agent / Workflow 的 2 处静态系统提示词抽到 `apps/agent/src/mastra/prompts/` 下的独立 markdown 文件，运行时加载，markdown 为唯一事实源。

**Architecture:** 新增 `loadPrompt(name)` 同步读文件工具，按三级候选路径解析（源码相对路径 → 打包产物相对路径 → cwd 回退）；两个调用点删除内联 `INSTRUCTIONS` 改用它；`build` 脚本追加拷贝 `*.md` 到 `.mastra/output/prompts/`。

**Tech Stack:** TypeScript (ESM)、mastra@1.41（rollup 打包，不支持 raw/md 导入）、vitest、pnpm workspace。

**Spec:** `docs/superpowers/specs/2026-12-10-prompts-markdown-design.md`

## Global Constraints

- 分支 `feat/prompts-markdown` 从 `main` 切出，worktree 位于 `.worktrees/prompts-markdown`；所有实现提交只落在该 worktree。
- 主工作区（`feat/sidebar-layout-router`）的未提交改动一律不碰。
- 提示词目录固定为 `apps/agent/src/mastra/prompts/`。
- `knowledge-doc-generator.md` 采用下方 Task 4 给出的中文版内容（逐字）；`personal-assistant.md` 采用 Task 3 给出的英文内容（逐字）。
- 不改动 `generateOutline` / `generateDocument` 的动态插值用户消息模板。
- 每个 Task 恰好一次 commit。
- 测试命令统一在 worktree 的 `apps/agent` 目录下执行：`pnpm test`（vitest run）、`pnpm typecheck`。

## Review Focus

- 打包产物 / dev 形态下 md 路径解析失败 → 必须抛出含候选路径的明确错误，绝不静默返回空提示词（Task 2 缺失文件测试）。
- md 文件尾部换行导致提示词与原文不一致 → `trimEnd()`（Task 2 trim 测试）。
- `mastra dev` 下 bundle 位置与源码不同 → cwd 回退候选路径生效（Task 2 cwd 回退测试）。
- 中文提示词迁移出现错漏 → 关键句必须出现在发给模型的请求体中（Task 4 测试）。
- 动态插值模板被误改 → 现有 generator 测试对 transcript / outline / sources 的断言保持通过（Task 4 全量回归）。

---

### Task 1: Worktree 准备与设计文档提交

**Files:**
- Create: worktree `.worktrees/prompts-markdown`（分支 `feat/prompts-markdown`，基于 `main`）
- Create: `docs/superpowers/specs/2026-12-10-prompts-markdown-design.md`（从主工作区同名未跟踪文件移入）
- Create: `docs/superpowers/plans/2026-12-10-prompts-markdown.md`（从主工作区同名未跟踪文件移入）

**Interfaces:**
- Produces: 后续所有 Task 的工作目录 `<worktree>/apps/agent`；`loadPrompt` 等路径均相对 worktree 根。

- [ ] **Step 1: 按 superpowers:using-git-worktrees 创建 worktree**

从 `main` 创建分支 `feat/prompts-markdown`，worktree 路径 `.worktrees/prompts-markdown`。创建后在 worktree 根执行 `pnpm install`。

- [ ] **Step 2: 移入设计文档与本计划**

把主工作区的 `docs/superpowers/specs/2026-12-10-prompts-markdown-design.md` 与 `docs/superpowers/plans/2026-12-10-prompts-markdown.md` **移动**（非复制）到 worktree 对应路径，主工作区不留副本。

- [ ] **Step 3: 验证基线测试通过**

Run: worktree 内 `cd apps/agent && pnpm test`
Expected: 全部 PASS（main 基线）。

- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/specs/2026-12-10-prompts-markdown-design.md docs/superpowers/plans/2026-12-10-prompts-markdown.md
git commit -m "docs: add prompts-markdown design and implementation plan"
```

### Task 2: loadPrompt 工具与单测

**Files:**
- Create: `apps/agent/src/mastra/prompts/load-prompt.ts`
- Test: `apps/agent/src/mastra/prompts/load-prompt.test.ts`

**Interfaces:**
- Produces: `export function loadPrompt(name: string): string` — 返回名为 `name` 的提示词 markdown 内容（`trimEnd()` 后）；所有候选路径都读不到时抛出 `Error`，message 含 `name` 与全部候选路径。Task 3 / 4 以 `loadPrompt('personal-assistant')`、`loadPrompt('knowledge-doc-generator')` 调用。

- [ ] **Step 1: 写失败测试**

`load-prompt.test.ts`，三个用例（用 `node:fs` 在测试内创建/清理临时文件，`afterEach` 兜底删除）：

```ts
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadPrompt } from './load-prompt'

const localFixture = fileURLToPath(new URL('./__test-local__.md', import.meta.url))
const tempDirs: string[] = []
afterEach(() => {
  rmSync(localFixture, { force: true })
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('loadPrompt', () => {
  it('reads markdown next to the module and trims trailing whitespace', () => {
    writeFileSync(localFixture, 'prompt body\n\n')
    expect(loadPrompt('__test-local__')).toBe('prompt body')
  })

  it('falls back to cwd/src/mastra/prompts when module-relative file is absent', () => {
    const dir = mkdtempSync(join(tmpdir(), 'prompts-'))
    tempDirs.push(dir)
    mkdirSync(join(dir, 'src/mastra/prompts'), { recursive: true })
    writeFileSync(join(dir, 'src/mastra/prompts/__test-cwd__.md'), 'from cwd')
    vi.spyOn(process, 'cwd').mockReturnValue(dir)
    expect(loadPrompt('__test-cwd__')).toBe('from cwd')
  })

  it('throws with the prompt name and candidate paths when nothing is found', () => {
    expect(() => loadPrompt('__missing__')).toThrow(/__missing__/)
    expect(() => loadPrompt('__missing__')).toThrow(/src\/mastra\/prompts/)
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm vitest run src/mastra/prompts/load-prompt.test.ts`
Expected: FAIL（`./load-prompt` 模块不存在）。

- [ ] **Step 3: 实现 `loadPrompt`**

`load-prompt.ts`：候选路径按序尝试 `readFileSync(path, 'utf-8')`，仅捕获 `ENOENT` 继续下一个（其他错误直接抛出），全部失败抛含 name 与候选路径的 `Error`；成功返回 `content.trimEnd()`。候选顺序：

```ts
const candidates = [
  fileURLToPath(new URL(`./${name}.md`, import.meta.url)), // 源码直跑 / vitest
  fileURLToPath(new URL(`./prompts/${name}.md`, import.meta.url)), // 打包产物：bundle 根旁的 prompts/
  resolve(process.cwd(), 'src/mastra/prompts', `${name}.md`), // mastra dev：cwd 为 apps/agent
]
```

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm vitest run src/mastra/prompts/load-prompt.test.ts`
Expected: 3 PASS。

- [ ] **Step 5: Commit**

```bash
git add apps/agent/src/mastra/prompts/load-prompt.ts apps/agent/src/mastra/prompts/load-prompt.test.ts
git commit -m "feat(agent): add loadPrompt utility for markdown system prompts"
```

### Task 3: personal-assistant 迁移（英文原样）

**Files:**
- Create: `apps/agent/src/mastra/prompts/personal-assistant.md`
- Modify: `apps/agent/src/mastra/agents/personal-assistant.ts`（删除 L8-14 的 `INSTRUCTIONS` 常量，`instructions` 改用 `loadPrompt`）
- Test: `apps/agent/src/mastra/agents/personal-assistant.test.ts`（追加用例）

**Interfaces:**
- Consumes: `loadPrompt(name: string): string`（Task 2）。

- [ ] **Step 1: 创建 markdown（逐字，文件尾允许一个换行）**

```markdown
You are a helpful personal assistant.

Use web-search when a question depends on current or external information.
Use web-fetch to read a specific source URL before summarizing or quoting it.
Keep source URLs in your answer and never invent search or page content.
Remember explicit user facts such as name, preferences, and goals when the user shares them.
If a web tool fails, explain the failure clearly and continue with the information you have.
```

- [ ] **Step 2: 追加一致性测试（行为保持型迁移的钉住测试）**

在现有 describe 内追加用例：读 md 文件内容与 agent 实际 instructions 逐字相等（复用现有用例的 memory/model 构造方式）：

```ts
it('loads instructions from the markdown prompt file', async () => {
  // …与现有用例相同的 memory/model/agent 构造…
  const md = readFileSync(
    new URL('../prompts/personal-assistant.md', import.meta.url),
    'utf-8',
  ).trimEnd()
  expect(await agent.getInstructions()).toBe(md)
  await memory.settled()
  await storage.close()
})
```

注：若 `agent.getInstructions()` 的返回类型非纯 string（mastra 类型可能为联合类型），用 `String(...)` 包裹后比较；以 typecheck 通过为准。

- [ ] **Step 3: 迁移调用点**

`personal-assistant.ts`：删除 `INSTRUCTIONS` 常量；`import { loadPrompt } from '../prompts/load-prompt'`；`instructions: loadPrompt('personal-assistant')`。

- [ ] **Step 4: 验证**

Run: `pnpm vitest run src/mastra/agents/personal-assistant.test.ts && pnpm typecheck`
Expected: 全部 PASS、typecheck 无错误。

- [ ] **Step 5: Commit**

```bash
git add apps/agent/src/mastra/prompts/personal-assistant.md apps/agent/src/mastra/agents/personal-assistant.ts apps/agent/src/mastra/agents/personal-assistant.test.ts
git commit -m "refactor(agent): move personal assistant instructions to markdown"
```

### Task 4: knowledge-doc-generator 迁移（中文版）

**Files:**
- Create: `apps/agent/src/mastra/prompts/knowledge-doc-generator.md`
- Modify: `apps/agent/src/mastra/workflows/knowledge-doc-generator.ts`（删除 L19-23 的 `INSTRUCTIONS` 常量，`instructions` 改用 `loadPrompt`；**不动**两个 generate 方法内的插值模板）
- Test: `apps/agent/src/mastra/workflows/knowledge-doc-generator.test.ts`（追加用例）

**Interfaces:**
- Consumes: `loadPrompt(name: string): string`（Task 2）；测试复用本文件现有 `createGenerator` / `requestBody` 辅助函数。

- [ ] **Step 1: 创建 markdown（逐字采用中文版，文件尾允许一个换行）**

```markdown
你是知识提炼专家，负责从用户和 AI 的问答对话中，提炼有效的知识。
只输出纯 markdown，绝对不要把整个回答包在代码围栏里。
用和对话相同的语言来写。
如果是大纲：第一行是 H1 文章标题，后面是带项目符号的 H2 小节。
如果是文档：按照给定的大纲来写，忠实于对话和引用的来源，保留来源 URL，绝不编造事实。
```

- [ ] **Step 2: 写失败测试**

追加用例：系统提示词关键句进入发给模型的请求体：

```ts
it('sends the Chinese markdown system instructions to the model', async () => {
  const { generator, fetchImpl } = createGenerator('# 标题')
  await generator.generateOutline({
    threadTitle: '会话标题',
    transcript: '**用户**：问题内容',
    sources: SOURCES,
  })
  expect(requestBody(fetchImpl)).toContain('你是知识提炼专家')
})
```

- [ ] **Step 3: 跑测试确认失败**

Run: `pnpm vitest run src/mastra/workflows/knowledge-doc-generator.test.ts`
Expected: 新用例 FAIL（main 基线为英文内联提示词），原有 2 用例 PASS。

- [ ] **Step 4: 迁移调用点**

删除 `INSTRUCTIONS` 常量；`import { loadPrompt } from '../prompts/load-prompt'`；`instructions: loadPrompt('knowledge-doc-generator')`。

- [ ] **Step 5: 验证（含动态模板回归）**

Run: `pnpm vitest run src/mastra/workflows/knowledge-doc-generator.test.ts && pnpm typecheck`
Expected: 3 用例全 PASS（原有 transcript/outline/sources 断言 unchanged）、typecheck 无错误。

- [ ] **Step 6: Commit**

```bash
git add apps/agent/src/mastra/prompts/knowledge-doc-generator.md apps/agent/src/mastra/workflows/knowledge-doc-generator.ts apps/agent/src/mastra/workflows/knowledge-doc-generator.test.ts
git commit -m "refactor(agent): move knowledge doc instructions to Chinese markdown prompt"
```

### Task 5: build 拷贝与全量验证

**Files:**
- Modify: `apps/agent/package.json`（`scripts.build`）

**Interfaces:**
- Consumes: Task 3 / 4 产出的 `src/mastra/prompts/*.md`；Task 2 的候选路径 2（bundle 根旁 `prompts/`）。

- [ ] **Step 1: 修改 build 脚本**

```json
"build": "mastra build && mkdir -p .mastra/output/prompts && cp src/mastra/prompts/*.md .mastra/output/prompts/"
```

- [ ] **Step 2: 构建并验证产物**

Run: `pnpm build && ls .mastra/output/prompts`
Expected: 构建成功；列出 `knowledge-doc-generator.md`、`personal-assistant.md`（仅 md，无 ts）。

- [ ] **Step 3: 全量回归**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS、无类型错误。

- [ ] **Step 4: Commit**

```bash
git add apps/agent/package.json
git commit -m "build(agent): copy markdown prompts into mastra build output"
```