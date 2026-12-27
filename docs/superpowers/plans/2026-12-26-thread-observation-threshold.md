# 会话级自动观察阈值修复实现计划

> **面向代理式工作者** 使用 superpowers:executing-plans，在当前工作区按 Inline Execution 逐任务执行。使用复选框（`- [ ]`）跟踪进度。沿用现有 Web 交互、请求校验与执行权机制。

**目标** 让每个会话的 Mastra 引擎按服务端绑定的预算判断自动观察，兼容旧记录、重建和恢复默认。

**架构** 复用全局 Memory，在会话执行权内读引擎有效阈值，按需更新单条 OM 记录。API 负责身份与执行顺序，记忆模块负责 SDK 交互。

**技术栈** TypeScript、Mastra Memory 1.42.0、Mastra Core 1.87.0、Vitest、Node Test Runner、PostgreSQL。

**规格** [修复会话上下文预算未作用于自动观察阈值](../specs/2026-12-26-thread-observation-threshold-design.md)

## 全局约束

- 修复按 L2 自审。沿用 `api → mastra/memory` 依赖方向。使用现有模块，不新增包、数据库迁移、HTTP 字段或前端设置。保留分支已有的无关改动和暂存区。
- 预算来自服务端 Binding。缺省直接用 128,000，显式预算向下取整到 80%。保留 40,000 的反思默认值、手动强制观察和回复结束时的完整预算判断。不能修改全局引擎、直接写私有配置或因切换预算清除记忆。
- 操作只针对已校验的用户和会话。在现有执行权与 `withExecutionFence` 范围内工作，遵守中止信号。不要假设 SDK 配置写入有数据库级代次校验。
- 下列命令从仓库根目录运行。集成测试只用 `pnpm db:test:up` 启动的隔离测试库，沿用 `apps/agent/tests/helpers/postgres.ts` 的容器校验与本地模拟提供商。失败测试必须因行为不符而失败。完整计划实施时每个任务单独提交一次，只提交任务涉及的文件。

## 文件与职责

以下路径均相对 `apps/agent/`，均为现有文件。

| 文件                                                                                                     | 改动                                         |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `src/mastra/memory/memory.ts`、`memory.test.ts`                                                          | 封装阈值计算和同步，用真实引擎验证           |
| `src/api/routes/chat.ts`、`conversations.ts`                                                             | 在聊天、编辑、手动压缩和分支重建中调用       |
| `src/runtime/runtime.ts`、`src/mastra/models/model-registry.ts`、`model-registry.test.ts`                | 移除旧的请求级阈值传递与重复计算             |
| `tests/integration/api/chat.integration.ts`、`guest-chat.integration.ts`、`conversations.integration.ts` | 验证真实路由、隔离、重建与 PostgreSQL 持久化 |

## 审查重点

1. 配置合并正确但引擎仍用旧值。Task 1 核对引擎阈值和观察决策。
2. 旧记录、恢复默认和并发串扰。Task 1、2 覆盖两条独立 Thread 及跨用户访问。
3. 竞争、同步失败和游客额度。Task 2 核对请求终止及资源释放。
4. 清除观察记录丢失覆盖。Task 3 核对编辑和分支。
5. 旧配置路径残留或预算口径混用。Task 2、3 复查调用方和回归测试。

---

### Task 1：封装会话阈值同步并验证真实观察决策

**文件** `src/mastra/memory/memory.ts`、`src/mastra/memory/memory.test.ts`。

- [x] 在现有 Memory 配置测试中复用 `InMemoryStore` 和 `createAgentMemory`。先用现有请求配置路径传入 200K，读实际输入处理器的引擎。测试“200K 会话在 128K 至 160K 间不提前观察”。用固定文本消息让引擎自行估算，禁止模拟 `getStatus`。

```typescript
expect(status.threshold).toBe(160_000)
expect(status.pendingTokens).toBeGreaterThanOrEqual(128_000)
expect(status.pendingTokens).toBeLessThan(160_000)
expect(status.shouldObserve).toBe(false)
expect(defaultStatus.shouldObserve).toBe(true)
```

- [x] 用 `createPersonalAssistant` 和 `MockLanguageModelV4` 分开模拟聊天和观察模型。对同一批约 140K 的消息运行真实流式对话，默认会话调用一次观察模型，200K 会话不调用，两者均完成一次聊天。预设标题，避免标题生成干扰计数。
- [x] 运行 `pnpm --filter agent exec vitest run src/mastra/memory/memory.test.ts`，确认旧路径实际返回 128,000。保留同一组断言，改为通过新增同步入口准备记录。
- [x] 在 `memory.ts` 导出 `syncObservationThreshold(memory: Memory, threadId: string, resourceId: string, limit: number | null, signal?: AbortSignal): Promise<void>`。读取 `memory.omEngine`，未启用时跳过。用 `getStatus({ threadId, resourceId, messages: [] })` 比较有效阈值，首次调用自动初始化记录。仅在不同值时调用 `memory.updateObservationalMemoryConfig({ threadId, resourceId, config: { observation: { messageTokens } } })`。读写异常向上传递。
- [x] 增加参数化测试“缺省与显式预算分别计算”，输入及预期为 `[[null,128000],[128000,102400],[200000,160000],[200001,160000],[400000,320000],[1000000,800000]]`。并发同步 A、B，恢复 A 默认后断言 `expect([a.threshold, b.threshold]).toEqual([128000, 320000])`。重复相同配置时用透传 spy 验证 `expect(update).toHaveBeenCalledTimes(1)`。用存储接口模拟反思换代，断言阈值、已有内容和游标在单纯更新配置时按预期保留。
- [x] 复跑上述 Vitest 命令，预期全部通过。提交 `fix(agent): 支持按会话同步自动观察阈值`。

### Task 2：接入普通聊天、游客和手动压缩

**文件** `src/api/routes/chat.ts`、`src/runtime/runtime.ts`、`src/mastra/models/model-registry{,.test}.ts`、`src/mastra/memory/memory{,.test}.ts`、`tests/integration/api/chat.integration.ts`、`tests/integration/api/guest-chat.integration.ts`。

- [x] 用已有路由测试夹具增加“旧会话首次聊天应用预算”“游客使用公共模型预算”“切换后手动压缩采用新阈值”。先创建无覆盖或旧值的记录，经真实 POST 后查询 `GET /context/usage`。现有游客公共模型与会员均使用 200K 预算。切换回缺省后验证恢复 128K。显式 128K 只在 Task 1 验证。

```typescript
assert.equal(memberUsage.messageThreshold, 160_000)
assert.equal(guestUsage.messageThreshold, 160_000)
assert.equal(resetUsage.messageThreshold, 128_000)
assert.equal(memberUsage.observationThreshold, 40_000)
```

- [x] 运行 `pnpm db:test:up`，再运行 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/chat.integration.ts tests/integration/api/guest-chat.integration.ts`，确认自定义预算仍得到旧阈值。
- [x] 在 `startChat` 取得执行权且排除文档任务冲突后重读绑定。沿用最新绑定执行模型能力校验并构建请求上下文。普通聊天在调用 `handleChatStream` 前完成 Task 1 的同步，放在已有错误清理范围内。编辑重发的重建顺序由 Task 3 验收。手动压缩在 `compactContext` 的执行权内确认绑定并在 `contextService.compact` 前同步。保持用量查询只读覆盖配置。
- [x] 移除 `runtime.memoryOptions`、`toMemoryOptions` 及仅为旧格式服务的 `AgentMemory.getMergedThreadConfig` 重写和类型。保留默认配置、其他请求选项和已有模型解析测试。将旧配置形状断言替换为 Task 1 的引擎行为覆盖。核对 `rg -n 'toMemoryOptions|runtime\.memoryOptions' apps/agent/src apps/agent/tests` 无残留。
- [x] 增加“越权和执行冲突不改写阈值”“同步失败后可重试”。对越权前后断言 `assert.equal(after.threshold, before.threshold)`。注入配置更新失败，断言 `assert.equal(providerCallsAfter, providerCallsBefore)`，恢复后同会话可重试，游客预留与并发槽位均释放。用量查询在同步前保持旧值，同步后反映新值。
- [x] 复跑本任务集成命令及 `pnpm typecheck:agent`、`pnpm test:agent`，预期无失败。提交 `fix(chat): 按当前会话预算校准聊天和手动压缩阈值`。

### Task 3：验证记忆重建、分支隔离与持久化

**文件** `src/api/routes/conversations.ts`、`src/api/routes/chat.ts`、`tests/integration/api/conversations.integration.ts`。核对 `src/mastra/memory/observational-memory-maintenance.ts` 的清除、重建与失败恢复。

- [x] 增加“200K 会话分支重建后立即保留覆盖”“已观察消息编辑后再生成仍使用原预算”。保留真实 OM 引擎和 PostgreSQL 存储，仅替换观察调用，聊天使用本地模拟提供商。通过聊天路由编辑重发，使待替换消息确实落入已观察范围。分支创建后、首次发送消息前查状态，随后切换分支模型并恢复默认预算，发送消息后核对源会话。

```typescript
assert.equal(forkUsage.messageThreshold, 160_000)
assert.equal(editedUsage.messageThreshold, 160_000)
assert.equal(resetForkUsage.messageThreshold, 128_000)
assert.equal(sourceUsage.messageThreshold, 160_000)
```

- [x] 运行 `pnpm --filter agent exec node --import tsx --test tests/integration/api/conversations.integration.ts`，确认分支清除记录后阈值回落到 128,000。若编辑用例已通过，保留为顺序回归保护。
- [x] 在新分支的执行权内，等待 `rebuildClonedThreadObservationalMemory` 成功，再用目标 Thread、所属资源与分支绑定调用 Task 1 接口。失败沿用现有分支清理。确保聊天同步位于 `replaceLatestUserMessage` 完成后、推理前，避免同轮重复写入。核对重建失败仍恢复原快照。
- [x] 关闭并重启测试后端，复用同一隔离数据库，首次聊天前读取原记录，断言 `assert.equal(reopenedUsage.messageThreshold, 160_000)`。验证只改配置不会删除消息或覆盖其他用户的记忆。
- [x] 复跑分支测试及 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/{chat,guest-chat,memory,runtime,conversations}.integration.ts`。运行 `pnpm test:agent`、`pnpm typecheck:agent`、`git diff --check`。预期全部通过，人工确认未引入反向依赖、额外全量历史读取或全局可变阈值。
- [x] 提交 `fix(agent): 在观察记忆重建后恢复会话阈值`。记录失败转通过的证据、持久化结果及未覆盖风险。

## 执行记录

- Task 1 的真实 Agent 流式测试复现了 200K 会话在约 140K 历史时提前观察。修复后，默认会话调用观察模型一次，200K 会话零次，两者均完成聊天。
- Task 2 在接入前分别读到聊天和手动整理阈值 128K。接入后，200K 聊天使用 160K，400K 手动整理使用 320K，恢复缺省后使用 128K。游客连续两次配置写入失败后仍可重试，未额外消耗模型额度。
- Task 3 复现了分支重建后阈值回落到 128K。修复后首次发消息前、编辑重发后及后端重启后均读到 160K。分支切换模型并恢复默认预算后使用 128K，源会话仍为 160K。分支同步失败清理与编辑重建失败恢复通过。
- 验证通过。Agent 单测 344 项，5 个文件的 PostgreSQL 集成测试 8 项，另通过类型检查与差异检查。测试使用本地模拟模型、同进程双后端实例及后端重启，未覆盖外部付费模型与独立进程租约失效期间的并发写入。
