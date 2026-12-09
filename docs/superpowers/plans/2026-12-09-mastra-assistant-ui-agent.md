# Mastra + Assistant UI Conversation Agent Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a pnpm workspace with a standalone Mastra agent, DeepSeek-backed web tools, persistent long-term memory, complete conversation management, and an Assistant UI frontend ready for later Electron integration.

**Architecture:** `apps/agent` owns the model, tools, LibSQL memory, conversation REST routes, and streaming chat route. `apps/web` owns only the Next.js/Assistant UI interface; it sends the newest message plus `memory.resource` and `memory.thread`, loads AI SDK v5 history from Mastra, and keys each chat runtime by thread ID so selection cannot leak messages between conversations.

**Tech Stack:** Node.js 24, pnpm 11.28.5, TypeScript, Mastra, LibSQL, OpenAI, DeepSeek Search/Fetch APIs, Next.js App Router, React, Assistant UI, AI SDK, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-09-mastra-assistant-ui-agent-design.md`

## Global Constraints

- Use pnpm workspaces and keep the generated `pnpm-lock.yaml`; do not use npm or yarn commands.
- Keep Mastra independent of Next.js; the browser calls `http://localhost:4111` and Web defaults to port 3000.
- Use OpenAI for chat through `OPENAI_API_KEY`; use DeepSeek only for tools through `DEEPSEEK_API_KEY`.
- Wrap DeepSeek standalone `POST /v1/tools/search` and `POST /v1/tools/fetch` APIs as `web-search` and `web-fetch` Mastra tools.
- Search defaults to five results and `need_content: false`; Fetch output is capped at 50,000 Unicode characters with explicit truncation metadata.
- Persist all threads, messages, tool results, and memory in LibSQL. localStorage contains only resource ID, selected thread ID, and UI preferences.
- Use one resource ID for the local single-user demo; reject cross-resource thread access.
- Only one generation may run at a time. Stop and settle it before creating, switching, or deleting a conversation.
- Manual titles are never overwritten by automatic titles.
- Do not add Electron, vector search, Observational Memory, Assistant Cloud, authentication, thread search, pinning, archiving, sharing, or bulk operations.
- The workspace is not a Git repository and no commits were requested; do not initialize Git or create commits during execution.

## Review Focus

- DeepSeek returns non-JSON, malformed JSON, or an API error: return a bounded, understandable tool error without leaking the API key. Task 1 owns response validation tests.
- A caller supplies another resource's thread ID: return 404 and never expose metadata or messages. Task 2 owns ownership tests.
- A fetched page exceeds 50,000 Unicode characters: persist only the truncated content and set `truncated: true` plus the original length. Task 1 owns Unicode truncation tests.
- The user switches or deletes while streaming: stop and settle before the mutation, then verify no late request writes into the newly selected thread. Task 5 owns ordering tests and Task 6 owns browser verification.
- Mastra already persists messages: do not add a second browser history writer. Task 4 verifies only the newest message is sent and Task 5 verifies history is loaded from Mastra after refresh.
- A manually renamed thread receives further messages: retain the manual title. Tasks 2 and 5 own backend and UI tests.

## File Structure

```text
package.json                         Root pnpm scripts and packageManager metadata
pnpm-workspace.yaml                  Workspace package discovery
tsconfig.base.json                   Shared strict TypeScript options
.env.example                         OpenAI, DeepSeek, model, storage, and Web endpoint examples
.gitignore                           Dependencies, builds, environment files, and local databases
apps/agent/
  package.json                       Mastra service scripts and dependencies
  src/config.ts                      Environment parsing and bounded runtime configuration
  src/mastra/index.ts                Mastra registration, storage, CORS, chat and conversation routes
  src/mastra/memory.ts               Shared LibSQL store and Memory configuration
  src/mastra/agents/personal-assistant.ts
  src/mastra/tools/deepseek-client.ts
  src/mastra/tools/web-search.ts
  src/mastra/tools/web-fetch.ts
  src/server/conversation-service.ts
  src/server/conversation-routes.ts
  src/**/*.test.ts                   Colocated unit/integration tests
apps/web/
  app/layout.tsx                     HTML shell and global styles
  app/page.tsx                       Conversation workspace entry
  app/assistant.tsx                  Reusable Assistant UI provider and chat runtime
  components/assistant-ui/           Official Thread and tool rendering components
  components/chat/conversation-workspace.tsx
  components/chat/thread-sidebar.tsx
  lib/api.ts                         Typed Mastra conversation API client
  lib/config.ts                      Public Mastra endpoint
  lib/identity.ts                    localStorage resource and selected-thread IDs
  lib/chat-transport.ts              Latest-message and memory request construction
  **/*.test.ts(x)                    Frontend unit/component tests
```

---

### Task 1: Workspace and DeepSeek Web Tools

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.gitignore`, `.env.example`
- Create: `apps/agent/package.json`, `apps/agent/tsconfig.json`, `apps/agent/vitest.config.ts`
- Create: `apps/agent/src/config.ts`
- Create: `apps/agent/src/mastra/tools/deepseek-client.ts`
- Create: `apps/agent/src/mastra/tools/web-search.ts`
- Create: `apps/agent/src/mastra/tools/web-fetch.ts`
- Test: `apps/agent/src/mastra/tools/deepseek-tools.test.ts`

**Interfaces:**
- Produces: `webSearchTool` with input `{ query: string; count?: number; oriQuestion?: string }` and output `{ results: DeepSeekSearchResult[] }`.
- Produces: `webFetchTool` with input `{ url: string }` and output `{ title: string; content: string; truncated: boolean; originalLength: number }`.
- Produces: `createDeepSeekClient(fetchImpl?: typeof fetch)` for deterministic mock-based tests.
- Produces: agent scripts `dev`, `build`, `test`, and `typecheck`; root `dev:agent`, `test:agent`, and `typecheck:agent` scripts.

- [ ] **Step 1: Create the pnpm workspace and install agent dependencies**

Set root `packageManager` to `pnpm@11.28.5`, include only `apps/*` in `pnpm-workspace.yaml`, and configure strict TypeScript. Add current compatible `@mastra/core`, `@mastra/memory`, `@mastra/libsql`, `@mastra/ai-sdk`, `ai`, and `zod` dependencies plus Mastra CLI, TypeScript, tsx, Vitest, and Node types as appropriate. Run `pnpm install` and verify `pnpm-lock.yaml` exists.

- [ ] **Step 2: Write failing DeepSeek client and tool tests**

Mock `fetch` and assert:
- Search sends bearer authentication, JSON content type, endpoint `/v1/tools/search`, `{ query, count: 5, need_content: false }`, and maps all documented result fields.
- Explicit `count`, `ori_question`, query operators, and empty result arrays are preserved.
- Fetch sends `{ url }` and maps `{ title, content }`.
- Inputs outside query length 1–128, count 1–50, URL length 8192, non-HTTP protocols, and credential-bearing URLs are rejected before network access.
- 408, 429, and 5xx receive at most two retries; 400, 401, 402, 403, 404, and malformed/non-JSON responses do not retry and never expose `DEEPSEEK_API_KEY` in errors.
- Fetch truncates by Unicode code points at 50,000, returns the true original length, and leaves shorter content unchanged.

- [ ] **Step 3: Run tests and verify the expected failure**

Run: `pnpm --filter agent test -- deepseek-tools.test.ts`
Expected: FAIL because the client and tools do not exist.

- [ ] **Step 4: Implement the bounded DeepSeek client**

In `deepseek-client.ts`, read `DEEPSEEK_API_KEY` only on the Mastra server, use an abort timeout, validate response JSON with zod, parse the documented `{ error: { message, type, param, code } }` envelope, and retry only 408/429/5xx with bounded backoff. Keep the base URL fixed at `https://api.deepseek.com`.

- [ ] **Step 5: Implement both Mastra tools**

Use `createTool` with zod schemas. Map `oriQuestion` to DeepSeek's `ori_question`; always force `need_content: false`. Put Unicode truncation in `web-fetch.ts`, including `truncated` and `originalLength` in the tool result.

- [ ] **Step 6: Run focused and complete agent checks**

Run: `pnpm --filter agent test -- deepseek-tools.test.ts && pnpm --filter agent typecheck`
Expected: all DeepSeek tests PASS and TypeScript exits 0.

### Task 2: Persistent Conversation Service and REST Routes

**Files:**
- Create: `apps/agent/src/server/conversation-service.ts`
- Create: `apps/agent/src/server/conversation-routes.ts`
- Test: `apps/agent/src/server/conversation-service.test.ts`
- Test: `apps/agent/src/server/conversation-routes.test.ts`

**Interfaces:**
- Consumes: Mastra `Memory` methods `listThreads`, `createThread`, `getThreadById`, `updateThread`, `deleteThread(threadId)`, and `recall({ threadId, perPage: false })`.
- Produces: `ConversationDTO = { id: string; resourceId: string; title: string; createdAt: string; updatedAt: string }`.
- Produces: `ConversationService` methods `list(resourceId)`, `create(resourceId)`, `get(resourceId, threadId)`, `messages(resourceId, threadId)`, `rename(resourceId, threadId, title)`, `ensureAutoTitle(resourceId, threadId, firstUserText)`, and `delete(resourceId, threadId)`.
- Produces REST routes rooted at `/conversations`, not `/api/*`, because Mastra reserves its default API prefix.

- [ ] **Step 1: Write failing service tests**

Use a fake Memory adapter and assert:
- `create` generates a server-side ID, title `新会话`, and metadata `{ titleSource: 'auto' }`.
- `list` filters by resource and sorts `updatedAt DESC`.
- `get`, `messages`, `rename`, and `delete` return/throw 404 for missing or different-resource threads.
- `rename` trims to 1–80 Unicode code points, preserves metadata, and sets `titleSource: 'manual'`.
- `ensureAutoTitle` uses the first 30 Unicode code points of nonblank first-user text, does nothing for blank text, and never replaces a manual title.
- `messages` converts recalled `MastraDBMessage[]` with `toAISdkV5Messages` and preserves text and tool parts.

- [ ] **Step 2: Run tests and verify failure**

Run: `pnpm --filter agent test -- conversation-service.test.ts`
Expected: FAIL because `ConversationService` is missing.

- [ ] **Step 3: Implement the conversation service**

Keep ownership checks in one private method that returns the owned thread or throws a 404 domain error. Preserve existing metadata on every update. Delete through `memory.deleteThread(threadId)` only after ownership succeeds. Return DTO dates as ISO strings.

- [ ] **Step 4: Write failing HTTP route tests**

Cover these exact routes and status codes:
- `GET /conversations?resourceId=...` → `{ conversations }`.
- `POST /conversations` `{ resourceId }` → 201 `{ conversation }`.
- `GET /conversations/:threadId?resourceId=...` → `{ conversation }`.
- `GET /conversations/:threadId/messages?resourceId=...` → `{ messages }`.
- `PATCH /conversations/:threadId` `{ resourceId, title }` → `{ conversation }`.
- `POST /conversations/:threadId/title` `{ resourceId, firstUserText }` → `{ conversation }`.
- `DELETE /conversations/:threadId?resourceId=...` → 204.
Assert invalid JSON/query/body gives 400 and cross-resource access gives 404 without a service call beyond ownership resolution.

- [ ] **Step 5: Run route tests and verify failure**

Run: `pnpm --filter agent test -- conversation-routes.test.ts`
Expected: FAIL because the route module is missing.

- [ ] **Step 6: Implement `createConversationRoutes(getMemory)` with `registerApiRoute`**

Use Hono context JSON/query/param APIs and zod validation. Build each route through a small shared error mapper only for 400, 404, and unexpected 500 responses; do not expose stack traces.

- [ ] **Step 7: Run conversation tests and type checking**

Run: `pnpm --filter agent test -- conversation && pnpm --filter agent typecheck`
Expected: service and route tests PASS; TypeScript exits 0.

### Task 3: Mastra Memory, Agent, and Streaming Registration

**Files:**
- Create: `apps/agent/src/mastra/memory.ts`
- Create: `apps/agent/src/mastra/agents/personal-assistant.ts`
- Create: `apps/agent/src/mastra/index.ts`
- Test: `apps/agent/src/mastra/memory.test.ts`
- Test: `apps/agent/src/mastra/agents/personal-assistant.test.ts`

**Interfaces:**
- Consumes: `webSearchTool`, `webFetchTool`, and `createConversationRoutes` from Tasks 1–2.
- Produces: `storage`, `agentMemory`, `personalAssistant`, and configured `mastra` singleton.
- Produces: streaming endpoint `/chat/:agentId`, including agent ID `personalAssistant`.
- Produces: default local file storage configurable with `MASTRA_STORAGE_URL`; `MODEL_ID` overrides the default OpenAI model.

- [ ] **Step 1: Write failing persistence and agent configuration tests**

Use a temporary file URL to create a thread through one Memory/storage instance, recreate those instances, and assert the thread remains readable. Assert a second temporary database does not contain it. Assert the Agent exposes `web-search` and `web-fetch`, uses resource-scoped Working Memory, retains the last 20 messages, and does not enable semantic recall or Observational Memory.

- [ ] **Step 2: Run tests and verify failure**

Run: `pnpm --filter agent test -- memory.test.ts personal-assistant.test.ts`
Expected: FAIL because memory and Agent modules are missing.

- [ ] **Step 3: Implement storage and memory**

Create one `LibSQLStore({ id: 'mastra-storage', url })`; use a project-local file by default and `:memory:` only in tests. Configure `Memory` with `lastMessages: 20` and `workingMemory: { enabled: true, scope: 'resource' }`. Supply a concise profile template for name, preferences, and goals.

- [ ] **Step 4: Implement the Agent and Mastra singleton**

Give the Agent instructions to use Search for current/external facts, Fetch for reading selected URLs, preserve source URLs, and remember explicit user profile facts. Register both tools, `agentMemory`, shared storage, `chatRoute({ path: '/chat/:agentId' })`, and conversation routes. Restrict CORS to `http://localhost:3000`; inject the agent Memory into `createConversationRoutes` through the server handler context.

- [ ] **Step 5: Run all agent verification**

Run: `pnpm --filter agent test && pnpm --filter agent typecheck && pnpm --filter agent build`
Expected: all tests PASS, type checking exits 0, and Mastra production build succeeds.

### Task 4: Assistant UI Streaming Chat and Tool Rendering

**Files:**
- Create: `apps/web/package.json` and standard Next.js App Router configuration
- Create: `apps/web/app/layout.tsx`, `apps/web/app/page.tsx`, `apps/web/app/assistant.tsx`
- Create: `apps/web/components/assistant-ui/*` through the official Assistant UI component generator
- Create: `apps/web/lib/config.ts`, `apps/web/lib/identity.ts`, `apps/web/lib/chat-transport.ts`
- Modify: `package.json`, `.env.example`
- Test: `apps/web/lib/identity.test.ts`, `apps/web/lib/chat-transport.test.ts`, `apps/web/app/assistant.test.tsx`

**Interfaces:**
- Consumes: `/chat/personalAssistant` from Task 3.
- Produces: `getOrCreateResourceId(storage?: Storage): string` using key `mastra-demo.resource-id` and `crypto.randomUUID()`.
- Produces: `createChatTransport({ resourceId, threadId })` returning `AssistantChatTransport`.
- Produces: `<Assistant resourceId threadId initialMessages onFinish />` with a runtime keyed by `threadId` in its parent.
- Produces: Web environment `NEXT_PUBLIC_MASTRA_URL=http://localhost:4111` and scripts `dev`, `build`, `test`, and `typecheck`.

- [ ] **Step 1: Scaffold Web without a Next.js API route**

Run `pnpm create next-app@latest apps/web` with TypeScript, Tailwind, ESLint, App Router, import alias `@/*`, `--use-pnpm`, `--disable-git`, and `--skip-install`; then install workspace dependencies. Add `@assistant-ui/react`, `@assistant-ui/ai-sdk`, `ai`, and the compatible AI SDK React package. Use `pnpm dlx assistant-ui@latest init --yes` inside `apps/web`, remove only the generated OpenAI `app/api/chat/route.ts`, and retain the generated Thread components. Add Vitest/jsdom/Testing Library configuration.

- [ ] **Step 2: Write failing identity and transport tests**

Assert resource IDs are stable, UUID-formatted, and recovered after a new storage-backed instance. Assert the transport targets `/chat/personalAssistant` and `prepareSendMessagesRequest` returns only the last message plus exact `{ memory: { resource, thread } }`; verify switching props changes the memory IDs and no API key appears in browser configuration.

- [ ] **Step 3: Run tests and verify failure**

Run: `pnpm --filter web test -- identity chat-transport`
Expected: FAIL because the helpers are missing.

- [ ] **Step 4: Implement identity and transport helpers**

Keep `NEXT_PUBLIC_MASTRA_URL` as the only endpoint configuration. Use `prepareSendMessagesRequest({ messages })` to return the newest message and current memory object; do not maintain a second message database in the browser.

- [ ] **Step 5: Write and run a failing Assistant component test**

Seed an AI SDK v5 text message and a tool part, render `<Assistant>`, and assert text, tool name, arguments, status, and output are visible. Run `pnpm --filter web test -- assistant` and expect FAIL because the component is missing.

- [ ] **Step 6: Implement the streaming UI**

Implement `useChatRuntime({ messages: initialMessages, transport })`, `AssistantRuntimeProvider`, generated `Thread`, and `ToolFallback`; expose loading, error, and stop controls from the Thread UI. Use a temporary local UUID thread on the page until Task 5 replaces it with server-managed selection.

- [ ] **Step 7: Verify both workspaces**

Run: `pnpm --filter web test && pnpm --filter web typecheck && pnpm --filter web build && pnpm --filter agent test`
Expected: frontend tests PASS, type checking and Next production build succeed, and agent tests remain green.

### Task 5: Complete Conversation Management and Cancellation Ordering

**Files:**
- Create: `apps/web/lib/api.ts`
- Create: `apps/web/components/chat/conversation-workspace.tsx`
- Create: `apps/web/components/chat/thread-sidebar.tsx`
- Modify: `apps/web/app/page.tsx`, `apps/web/app/assistant.tsx`
- Modify: `apps/web/lib/identity.ts`
- Test: `apps/web/lib/api.test.ts`
- Test: `apps/web/components/chat/conversation-workspace.test.tsx`
- Test: `apps/web/components/chat/thread-sidebar.test.tsx`

**Interfaces:**
- Consumes: every `/conversations` route from Task 2 and `<Assistant>` from Task 4.
- Produces: typed API functions `listConversations`, `createConversation`, `getConversation`, `getConversationMessages`, `renameConversation`, `ensureAutoTitle`, and `deleteConversation`.
- Produces: `getSelectedThreadId()` / `setSelectedThreadId()` using key `mastra-demo.selected-thread-id`.
- Produces: `<ConversationWorkspace>` owning selected thread, loaded history, generating state, and a `stopAndSettle` callback supplied by the active Assistant runtime.

- [ ] **Step 1: Write failing API client tests**

Mock fetch and assert exact methods, query parameters, JSON bodies, 204 handling, and bounded errors for non-2xx/malformed responses. Verify no conversation API writes message bodies and no secrets are attached.

- [ ] **Step 2: Implement the typed API client**

Use one `request<T>` helper for JSON and error handling. `getConversationMessages` returns AI SDK v5 `UIMessage[]`; all conversation functions require the current resource ID.

- [ ] **Step 3: Write failing workspace behavior tests**

Cover:
- Initial load lists conversations, restores a valid selected ID, fetches history from Mastra, and creates/selects a conversation when none exists.
- New, switch, rename, and delete update the list and selected ID; deleting the active thread selects the next thread or creates a new one.
- `Assistant` is keyed by thread ID and receives that thread's fetched history, with no localStorage message copy and no extra history append request.
- New/switch/delete await `stopAndSettle` before the REST mutation or history load; a late completion from thread A cannot update thread B.
- First completed response requests an automatic title from the first user text; subsequent responses and manually renamed threads do not trigger replacement.
- Delete requires confirmation; failed requests show an error and preserve a usable selection.

- [ ] **Step 4: Run component tests and verify failure**

Run: `pnpm --filter web test -- conversation-workspace thread-sidebar`
Expected: FAIL because the workspace and sidebar do not exist.

- [ ] **Step 5: Implement the sidebar and controlled workspace**

Render New, conversation selection, inline rename, and delete-confirmation controls. On selection, stop current generation, load messages, then render `<Assistant key={threadId}>`. Disable duplicate actions while a transition is pending. Persist only resource and selected thread IDs. Use `onFinish` to request an automatic title only after the first exchange and refresh list metadata afterward.

- [ ] **Step 6: Wire stop-and-settle behavior**

Have the active Assistant expose its runtime stop function through a stable callback/ref. Await stream termination before resolving `stopAndSettle`; retain whatever partial content Mastra persisted and reload it on the next selection. Never send A's memory IDs with B's selected thread.

- [ ] **Step 7: Run the complete automated suite**

Run: `pnpm --filter agent test && pnpm --filter agent typecheck && pnpm --filter agent build && pnpm --filter web test && pnpm --filter web typecheck && pnpm --filter web build`
Expected: all agent and Web tests PASS, type checks exit 0, and both production builds succeed.

### Task 6: Root Developer Workflow and Real Acceptance Verification

**Files:**
- Modify: `package.json`, `.env.example`, `.gitignore`
- Modify: any implementation/test file needed to correct a verified acceptance failure

**Interfaces:**
- Produces: root `dev`, `dev:web`, `dev:agent`, `test`, `typecheck`, and `build` commands using pnpm workspace filters and a concurrent process runner.
- Produces: documented environment keys `OPENAI_API_KEY`, `DEEPSEEK_API_KEY`, `MODEL_ID`, `MASTRA_STORAGE_URL`, and `NEXT_PUBLIC_MASTRA_URL` without real secrets.

- [ ] **Step 1: Finalize root scripts and environment examples**

Make `pnpm dev` start Web on 3000 and Mastra on 4111. Ignore `.env*` except `.env.example`, local database files, build output, coverage, and dependencies. Ensure all commands run from a clean checkout after `pnpm install`.

- [ ] **Step 2: Run clean automated verification**

Run: `pnpm test && pnpm typecheck && pnpm build`
Expected: exit 0 for every command. Investigate failures at their source rather than weakening assertions.

- [ ] **Step 3: Start both services and verify ordinary streaming chat in a browser**

Run `pnpm dev` in the background, open `http://localhost:3000`, send a normal message, and confirm streamed output, stop behavior, and no browser/server console errors. If API keys are absent, record this as an unverified real-model check rather than claiming success.

- [ ] **Step 4: Verify real DeepSeek tool calls with minimal billable requests**

Ask a current-events question that requires one Search, inspect the visible `web-search` arguments/results, then ask the Agent to read one returned URL and inspect `web-fetch` title/Markdown/truncation metadata. Confirm sources are real URLs and failed requests produce bounded UI errors.

- [ ] **Step 5: Verify complete session persistence and memory**

Create two conversations, rename one manually, generate further messages, and confirm the title stays unchanged. Refresh and restart both services; verify list, titles, messages, and tool results reload from LibSQL. Store a name/preference in thread A and recall it in new thread B to prove resource-scoped Working Memory. Delete a conversation only after the test data is no longer needed and confirm it stays deleted after refresh.

- [ ] **Step 6: Verify interruption ordering and edge cases**

Stop a response, switch during generation, and delete after stopping; reload histories and confirm no cross-thread writes or duplicate messages. Exercise an invalid Fetch URL and simulated provider failure, confirming the page remains usable. Test an oversized Fetch response through its automated mock rather than downloading an arbitrarily large real page.

- [ ] **Step 7: Report evidence and remaining limits**

Report the exact automated commands and browser scenarios that passed, any real-provider checks blocked by missing credentials/access, DeepSeek tool costs incurred, and the unchanged non-goals. Provide concise Chinese startup instructions using `pnpm install`, environment configuration, and `pnpm dev`.
