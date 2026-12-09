# Streamdown Renderer Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the assistant message Markdown renderer with Streamdown and enable Shiki, Mermaid, KaTeX, and CJK without changing thread behavior.

**Architecture:** Keep the exported `MarkdownText` component as the stable boundary used by text and reasoning parts. Replace only its renderer internals, keep the existing visual component overrides, and configure Streamdown's four plugins plus global Tailwind/KaTeX styles.

**Tech Stack:** Next.js 16, React 19, Assistant UI, Streamdown, Shiki, Mermaid, KaTeX, Tailwind CSS 4, Vitest, Testing Library, pnpm.

**Spec:** `docs/superpowers/specs/2026-12-09-streamdown-migration-design.md`

## Global Constraints

- Execute inline in the current workspace; do not use a worktree or subagent-driven development.
- Use pnpm workspace commands only.
- Keep `MarkdownText` and its existing call sites in `thread.aui.tsx` and `reasoning.aui.tsx` unchanged.
- Enable exactly `code`, `mermaid`, `math`, and `cjk`; use Shiki themes `github-light` and `github-dark`.
- Preserve `defer` and Streamdown's default incomplete-Markdown repair behavior.
- Inspect installed type declarations before component edits; do not guess API details.
- Do not change agent, transport, persistence, tool-call UI, or page layout.
- Do not create Git commits unless the user explicitly requests them.

## Review Focus

- Incomplete fenced code, Mermaid, or formula during streaming: preserve streaming mode and remend rather than eagerly treating partial source as final. Task 1 checks `mode`, `defer`, and that incomplete parsing is not disabled.
- Light and dark themes: both Shiki themes must be passed in the documented order. Task 1 asserts the exact tuple.
- Invalid Mermaid source: the message must remain mounted and expose the plugin's error/fallback UI. Task 2 adds an invalid-diagram smoke assertion without asserting third-party SVG internals.
- Tailwind v4 does not scan dependencies: all five package sources must be declared or controls render unstyled. Task 1 checks the generated CSS through the production build.
- Existing tool calls, persisted errors, and runtime cancellation must not regress. Task 2 runs the existing Assistant test suite.

## File Structure

- `apps/web/components/assistant-ui/elements/markdown-text.tsx`: Streamdown primitive, four plugins, and existing Markdown visual overrides.
- `apps/web/components/assistant-ui/elements/markdown-text.test.tsx`: focused renderer configuration tests with heavy rendering mocked at the primitive boundary.
- `apps/web/app/assistant.test.tsx`: real-renderer Markdown and invalid-Mermaid regression coverage.
- `apps/web/app/globals.css`: Tailwind `@source` entries for Streamdown and its installed plugins.
- `apps/web/package.json`, `pnpm-lock.yaml`: direct dependency migration.

---

### Task 1: Replace the Markdown renderer and configure Streamdown

**Files:**
- Modify: `apps/web/package.json`
- Modify: `pnpm-lock.yaml`
- Create: `apps/web/components/assistant-ui/elements/markdown-text.test.tsx`
- Modify: `apps/web/components/assistant-ui/elements/markdown-text.tsx`
- Modify: `apps/web/app/globals.css`

**Interfaces:**
- Consumes: existing `<MarkdownText />` usage from text and reasoning message parts.
- Produces: unchanged `MarkdownText` export backed by `StreamdownTextPrimitive` with `plugins={{ code, math, mermaid, cjk }}`.

- [ ] **Step 1: Install the new dependencies and inspect their local types**

Run:

```bash
pnpm --filter web add @assistant-ui/react-streamdown streamdown @streamdown/code @streamdown/mermaid @streamdown/math @streamdown/cjk
```

Read the installed `StreamdownTextPrimitiveProps`, component types, and code-block hook declarations. Confirm compatibility with `@assistant-ui/react@0.15.38` and React 19.

- [ ] **Step 2: Write the failing renderer configuration test**

Create `markdown-text.test.tsx`. Mock the four plugin modules with stable sentinel objects and mock `StreamdownTextPrimitive` to capture props and render `data-testid="streamdown-primitive"`. Render `Assistant` with one seeded assistant text message, then assert:

```ts
expect(screen.getByTestId('streamdown-primitive')).toBeInTheDocument()
expect(capturedProps.plugins).toStrictEqual({ code, math, mermaid, cjk })
expect(capturedProps.shikiTheme).toStrictEqual(['github-light', 'github-dark'])
expect(capturedProps).toMatchObject({ mode: 'streaming', defer: true, className: 'aui-md' })
expect(capturedProps.parseIncompleteMarkdown).not.toBe(false)
expect(capturedProps.components).toMatchObject({
  h1: expect.any(Function),
  table: expect.any(Function),
  code: expect.any(Function),
})
```

The plugin assertions must compare against the same sentinel identities exported by the mocks, not merely object keys.

- [ ] **Step 3: Run the focused test and verify RED**

Run `pnpm --filter web test -- markdown-text.test.tsx`.

Expected: FAIL because the current renderer never mounts the mocked Streamdown primitive.

- [ ] **Step 4: Implement the Streamdown renderer**

In `markdown-text.tsx`:

- Import `StreamdownTextPrimitive` and `useIsStreamdownCodeBlock` from `@assistant-ui/react-streamdown`.
- Import `code`, `math`, `mermaid`, and `cjk` from their packages; define the plugin object at module scope.
- Import `katex/dist/katex.min.css` once.
- Render with `mode="streaming"`, `defer`, `className="aui-md"`, the four plugins, and `shikiTheme={["github-light", "github-dark"]}`.
- Preserve the existing heading, paragraph, link, quote, list, table, inline-code, and other visual overrides as a module-scope Streamdown components object.
- Keep `pre` and `code` overrides as a pair so Streamdown's compatibility adapter preserves their styling; `code` uses `useIsStreamdownCodeBlock` to apply the inline-code class only outside fenced blocks. Let Streamdown's code plugin own tokenization and controls, and remove the old `CodeHeader` and copy-button implementation.
- Remove the old memoization and shallow-stability helpers; the plugin and component maps are stable module-scope constants.

- [ ] **Step 5: Add Tailwind and plugin CSS configuration**

Add these entries immediately after the Tailwind import in `app/globals.css`:

```css
@source "../node_modules/streamdown/dist/*.js";
@source "../node_modules/@streamdown/code/dist/*.js";
@source "../node_modules/@streamdown/math/dist/*.js";
@source "../node_modules/@streamdown/mermaid/dist/*.js";
@source "../node_modules/@streamdown/cjk/dist/*.js";
```

Keep the existing shadcn design tokens and dark variant unchanged.

- [ ] **Step 6: Run the focused test and verify GREEN**

Run `pnpm --filter web test -- markdown-text.test.tsx`.

Expected: PASS, including exact plugin identities, themes, streaming mode, and deferred parsing.

### Task 2: Add rendering regressions and complete dependency cleanup

**Files:**
- Modify: `apps/web/app/assistant.test.tsx`
- Modify: `apps/web/package.json`
- Modify: `pnpm-lock.yaml`

**Interfaces:**
- Consumes: the Task 1 `MarkdownText` implementation.
- Produces: verified ordinary Markdown/GFM behavior and safe invalid-Mermaid fallback with no old direct renderer dependencies.

- [ ] **Step 1: Add real-renderer regression coverage**

Add an Assistant test seeded with bold text, strikethrough, inline code, a TypeScript fence, inline and block math, CJK text, and an invalid Mermaid fence. Assert:

- `<strong>`, `<del>`, and inline `<code>` preserve their content and existing inline-code class.
- The code fence retains the exact source text and eventually receives Shiki output (`.shiki`).
- Inline and block math produce `.katex` elements.
- Chinese, Japanese, and Korean text remains present.
- Rendering invalid Mermaid does not throw or unmount the surrounding message; assert the plugin's rendered error/fallback region using the stable attribute exposed by the installed version.

If jsdom lacks a browser-only Mermaid API, polyfill only that API in the test; do not mock the plugin in this real-renderer test.

- [ ] **Step 2: Run the integration test and fix only migration-related failures**

Run `pnpm --filter web test -- assistant.test.tsx`.

Expected: all existing and new Assistant tests PASS. Preserve existing production behavior rather than weakening assertions to accommodate a regression.

- [ ] **Step 3: Remove obsolete direct dependencies**

Run:

```bash
pnpm --filter web remove @assistant-ui/react-markdown remark-gfm
```

Confirm no application source imports either package. It is acceptable for `react-markdown` to remain transitively required by `react-streamdown`.

- [ ] **Step 4: Run the complete Web verification suite**

Run separately and inspect each result:

```bash
pnpm --filter web test
pnpm --filter web typecheck
pnpm --filter web lint
pnpm --filter web build
```

Expected: all commands exit 0. The production build must compile the Tailwind `@source` entries and KaTeX CSS without errors.

- [ ] **Step 5: Review the final diff and report evidence**

Check that only the approved renderer, styles, tests, dependencies, lockfile, and planning documents changed. Report test/build results and any browser-only behavior that still requires manual verification; do not claim unexecuted checks passed.
