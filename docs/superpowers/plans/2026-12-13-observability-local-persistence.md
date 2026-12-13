# Observability 本地持久化实施计划

> **面向代理式工作者：** 必需子技能：使用 superpowers:executing-plans，逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 启用 Mastra Observability，将脱敏后的 trace 100% 持久化到现有 LibSQL，并保留最近 10,000 条 trace。

**架构：** 在 Agent 单例中注册 `Observability + MastraStorageExporter + SensitiveDataFilter`，复用现有 `LibSQLStore`。独立 maintenance 模块通过 observability storage 的 `listTracesLight` 和 `batchDeleteTraces` 按数量清理；Agent 进程内每小时调度一次，并跳过运行中的 trace。

**技术栈：** TypeScript、Mastra 1.87、`@mastra/observability` 1.25、LibSQL、Vitest

**规格：** `docs/superpowers/specs/2026-12-13-observability-local-persistence-design.md`

## 全局约束

- 复用 `apps/agent/src/mastra/index.ts` 中现有的 `LibSQLStore` 实例，不新增数据库或路径配置。
- 开发环境继续使用 `data/mastra.db`，桌面端继续使用 userData 目录中的数据库。
- trace 数量按 root trace 计数，不按 span 计数，避免多步骤 Workflow 被部分清理。
- 单次 `batchDeleteTraces` 最多传入 1,000 个 trace ID。
- 100% 采样，导出前使用 `SensitiveDataFilter` 脱敏。
- 不接入 Mastra Platform 或其他远程 Exporter。
- 不改变会话 Memory、消息或知识文档数据的保留策略。
- 不实现数据库文件级压缩或 VACUUM。
- 清理间隔内允许短暂超出上限；`RUNNING` trace 不删除。

## 审查重点

- 大量历史 trace 超过上限时，清理是否从旧到新分批执行且不超出单批 1,000 条。
- 最旧 trace 仍在运行时，是否跳过并继续寻找可删除的已完成 trace。
- 清理与定时器重叠或前一次失败时，是否不会阻塞请求或产生并发删除。
- 无效的 `MASTRA_OBSERVABILITY_MAX_TRACES` 是否明确报错，而不是静默使用错误值。
- trace 删除是否只影响 observability 数据，不误删会话、消息或知识文档。

---

### Task 1：注册本地 Observability

**文件：**
- 修改：`apps/agent/package.json`
- 修改：`apps/agent/src/mastra/index.ts`
- 修改：`apps/agent/src/mastra/index.test.ts`
- 修改：`pnpm-lock.yaml`

**接口：**
- 使用：现有 `storage: LibSQLStore`
- 产出：`export const observability: Observability`

- [ ] **步骤 1：编写失败测试**

在 `index.test.ts` 的 Mastra singleton 用例中增加：

```ts
expect(module.observability).toBeDefined()
```

- [ ] **步骤 2：运行测试，确认失败**

运行：`pnpm --filter agent test src/mastra/index.test.ts`
预期：失败，`module.observability` 为 `undefined`

- [ ] **步骤 3：安装依赖并注册 Observability**

运行：`pnpm --filter agent add @mastra/observability@^1.25.1`

在 `index.ts` 导入 `Observability`、`MastraStorageExporter`、`SensitiveDataFilter`，创建并导出：

```ts
export const observability = new Observability({
  configs: {
    default: {
      serviceName: 'mastra-demo-agent',
      sampling: { type: 'always' },
      exporters: [new MastraStorageExporter()],
      spanOutputProcessors: [new SensitiveDataFilter()],
    },
  },
})
```

在 `new Mastra(...)` 中增加 `observability`。

- [ ] **步骤 4：运行测试，确认通过**

运行：`pnpm --filter agent test src/mastra/index.test.ts`
预期：通过

- [ ] **步骤 5：提交**

```bash
git add apps/agent/package.json apps/agent/src/mastra/index.ts apps/agent/src/mastra/index.test.ts pnpm-lock.yaml
git commit -m "feat(agent): 启用 observability 本地持久化"
```

### Task 2：实现按数量清理 trace

**文件：**
- 创建：`apps/agent/src/mastra/observability-maintenance.ts`
- 创建：`apps/agent/src/mastra/observability-maintenance.test.ts`

**接口：**
- 使用：`ObservabilityStorage.listTracesLight`、`ObservabilityStorage.batchDeleteTraces`
- 产出：
  - `DEFAULT_OBSERVABILITY_MAX_TRACES = 10_000`
  - `parseObservabilityMaxTraces(value: string | undefined): number`
  - `pruneObservabilityTraces(storage: MastraCompositeStore, maxTraces: number): Promise<number>`

- [ ] **步骤 1：编写失败测试**

覆盖以下行为：

```ts
expect(parseObservabilityMaxTraces(undefined)).toBe(10_000)
expect(parseObservabilityMaxTraces('25000')).toBe(25_000)
expect(() => parseObservabilityMaxTraces('0')).toThrow()
expect(() => parseObservabilityMaxTraces('1.5')).toThrow()

await pruneObservabilityTraces(fakeStorage, 2)
// total=4，最旧两条已完成 trace 被删除，返回 2

await pruneObservabilityTraces(fakeStorage, 2)
// 最旧一条 RUNNING、后两条已完成时删除后两条，返回 2

await pruneObservabilityTraces(fakeStorage, 10)
// total=4，不调用 batchDeleteTraces，返回 0
```

另增分批用例：`excess = 1001` 时调用两次 `batchDeleteTraces`，参数分别为 1,000 和 1 个 trace ID。

- [ ] **步骤 2：运行测试，确认失败**

运行：`pnpm --filter agent test src/mastra/observability-maintenance.test.ts`
预期：失败，模块或导出不存在

- [ ] **步骤 3：实现 maintenance 模块**

实现 `parseObservabilityMaxTraces`：未设置返回 10,000；必须是可表示的正整数，否则抛出包含 `MASTRA_OBSERVABILITY_MAX_TRACES` 的错误。

实现 `pruneObservabilityTraces`：

1. `const store = await storage.getStore('observability')`，不存在时返回 0。
2. 使用 `listTracesLight`，`pagination: { page: 1, perPage: 1000 }`、`orderBy: { field: 'startedAt', direction: 'ASC' }` 读取第一页和 `pagination.total`。
3. `excess <= 0` 时返回 0。
4. 逐页收集 `status !== 'RUNNING'` 的 `traceId`，直到凑够 `excess` 或 `hasMore === false`。
5. 按每批最多 1,000 个 ID 调用 `batchDeleteTraces`。
6. 返回实际请求删除的 trace 数量。

- [ ] **步骤 4：运行测试，确认通过**

运行：`pnpm --filter agent test src/mastra/observability-maintenance.test.ts`
预期：通过

- [ ] **步骤 5：提交**

```bash
git add apps/agent/src/mastra/observability-maintenance.ts apps/agent/src/mastra/observability-maintenance.test.ts
git commit -m "feat(agent): 增加 trace 数量上限清理"
```

### Task 3：接入定时维护与环境配置

**文件：**
- 修改：`apps/agent/src/mastra/observability-maintenance.ts`
- 修改：`apps/agent/src/mastra/observability-maintenance.test.ts`
- 修改：`apps/agent/src/mastra/index.ts`
- 修改：`.env.example`

**接口：**
- 使用：Task 2 的 `pruneObservabilityTraces`
- 产出：
  - `startObservabilityMaintenance(storage: MastraCompositeStore, options?: { maxTraces?: number; firstDelayMs?: number; intervalMs?: number; onError?: (error: unknown) => void }): () => void`

- [ ] **步骤 1：编写失败测试**

使用 Vitest fake timers 覆盖：

```ts
const stop = startObservabilityMaintenance(fakeStorage, {
  maxTraces: 2,
  firstDelayMs: 1_000,
  intervalMs: 3_600_000,
})
// 推进 999ms 不清理；推进 1ms 后清理一次
// 第一次清理 Promise 未完成时推进到下一个周期，不产生第二次并发清理
// 调用 stop() 后不再触发清理
```

- [ ] **步骤 2：运行测试，确认失败**

运行：`pnpm --filter agent test src/mastra/observability-maintenance.test.ts`
预期：失败，`startObservabilityMaintenance` 不存在

- [ ] **步骤 3：实现定时维护并接入单例**

实现递归 `setTimeout` 调度：首次延迟默认 60,000ms，后续间隔默认 3,600,000ms；timer 调用 `unref()`；上一次运行结束后才安排下一次；`stop()` 清除待执行 timer。异常通过 `onError` 回调记录，默认 `console.error`。

在 `index.ts` 中：

```ts
const observabilityMaxTraces = parseObservabilityMaxTraces(
  process.env.MASTRA_OBSERVABILITY_MAX_TRACES,
)
startObservabilityMaintenance(storage, { maxTraces: observabilityMaxTraces })
```

在 `.env.example` 增加：

```dotenv
MASTRA_OBSERVABILITY_MAX_TRACES=10000
```

- [ ] **步骤 4：运行测试，确认通过**

运行：`pnpm --filter agent test src/mastra/observability-maintenance.test.ts src/mastra/index.test.ts`
预期：通过

- [ ] **步骤 5：提交**

```bash
git add apps/agent/src/mastra/observability-maintenance.ts apps/agent/src/mastra/observability-maintenance.test.ts apps/agent/src/mastra/index.ts .env.example
git commit -m "feat(agent): 调度 trace 定期清理"
```

### Task 4：LibSQL 集成验证与完整验收

**文件：**
- 创建：`apps/agent/src/mastra/observability-maintenance.integration.test.ts`
- 修改：`apps/agent/src/mastra/index.test.ts`（仅在集成测试暴露注册问题时）

**接口：**
- 使用：真实 `LibSQLStore`、Task 2 的 `pruneObservabilityTraces`
- 产出：可重复运行的集成测试，验证持久化与整条 trace 清理

- [ ] **步骤 1：编写失败测试**

使用临时 LibSQL 数据库：

1. 创建 3 条 root trace，每条包含 1 个 child span。
2. 将其中一条 root span 保持 `endedAt: null`，模拟 RUNNING。
3. 断言 `listTracesLight` 返回 3 条，child span 可通过 `getTrace` 读取。
4. 调用 `pruneObservabilityTraces(storage, 1)`。
5. 断言返回 2，RUNNING trace 仍存在，两条已完成 trace 的 root 与 child span 均被删除。
6. 创建一条会话 thread 和 message，清理后仍可读取。

- [ ] **步骤 2：运行测试，确认失败**

运行：`pnpm --filter agent test src/mastra/observability-maintenance.integration.test.ts`
预期：失败，清理逻辑或测试夹具存在缺口

- [ ] **步骤 3：修复实现或测试夹具**

仅修复导致集成测试失败的最小问题，不扩展功能。

- [ ] **步骤 4：运行完整验证**

运行：

```bash
pnpm test
pnpm typecheck
pnpm format:check
```

预期：全部通过

- [ ] **步骤 5：提交**

```bash
git add apps/agent/src/mastra/observability-maintenance.integration.test.ts apps/agent/src/mastra/index.test.ts apps/agent/src/mastra/observability-maintenance.ts apps/agent/src/mastra/observability-maintenance.test.ts
git commit -m "test(agent): 验证 trace 持久化与清理隔离"
```
