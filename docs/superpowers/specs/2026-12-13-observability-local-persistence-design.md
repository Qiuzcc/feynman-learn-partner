# Observability 本地持久化设计

## 意图与原因

为本地开发和桌面端启用 Mastra Observability：Agent 与 Workflow 的运行 trace 写入现有 LibSQL Storage，可在本地 Studio 调试，并保留最近运行记录用于问题排查。

## 目标

- 100% 采样，不丢失本地调试所需的 trace。
- 使用 `SensitiveDataFilter` 在导出前脱敏密码、令牌、密钥等敏感字段。
- 使用 `MastraStorageExporter` 将 trace 持久化到现有 `MASTRA_STORAGE_URL` 对应的 LibSQL 数据库。
- 固定保留最近 10,000 条 trace，超出时按开始时间从旧到新整条删除。
- 清理过程不删除 `RUNNING` trace，不阻塞 Agent 启动，不出现重叠清理。

## 非目标

- 不接入 Mastra Platform 或其他远程 Exporter。
- 不改变会话 Memory、消息或知识文档数据的保留策略。
- 不实现数据库文件级压缩或 VACUUM；LibSQL 会复用已释放页面。
- 不承诺小时级清理周期内的硬实时数量上限；清理刚结束时最多短暂超出设定值。

## 约束

- 复用 `apps/agent/src/mastra/index.ts` 中现有的 `LibSQLStore` 实例，不新增数据库或路径配置。
- 开发环境继续使用 `data/mastra.db`，桌面端继续使用 userData 目录中的数据库。
- trace 数量按 root trace 计数，不按 span 计数，避免多步骤 Workflow 被部分清理。
- 单次 `batchDeleteTraces` 最多传入 1,000 个 trace ID。

## 方案

考虑过三种方案：

1. **仅本地 Studio 调试**：配置本地 Exporter，不做数量清理。实现最简单，但数据库会无限增长。
2. **按时间过期**：使用 Mastra 内置 `retention + prune()`。实现直接，但低流量时可能过早丢失记录，高流量时又可能短时间积压过多。
3. **按数量保留**：使用本地 Exporter 持久化，并由 Agent 进程内的维护定时器按 trace 数量清理。兼顾调试回溯和存储上限，适合当前本地/桌面端形态。

采用方案 3。

### Observability 配置

在 `apps/agent/src/mastra/index.ts` 中注册：

- `new Observability({ configs: { default: { serviceName: 'mastra-demo-agent', sampling: { type: 'always' }, exporters: [new MastraStorageExporter()], spanOutputProcessors: [new SensitiveDataFilter()] } } })`
- 将其实例作为 `new Mastra({ observability })` 的参数。
- 新增 `@mastra/observability` 依赖，版本与当前 Mastra 主版本保持一致。

### 数量清理

新增独立的 observability maintenance 模块，职责限定为：

1. 通过 `storage.getStore('observability')` 获取 observability domain。
2. 使用 `listTracesLight` 按 `startedAt ASC` 分页读取 root trace，并读取 `pagination.total`。
3. 计算 `excess = total - maxTraces`；不大于 0 时直接结束。
4. 从最旧 trace 开始收集非 `RUNNING` 的 trace ID，直到凑够 `excess` 或遍历完成为止。
5. 按每批最多 1,000 个 ID 调用 `batchDeleteTraces`，整条删除 trace 及其关联 span、metrics、logs、scores、feedback。
6. 返回删除数量；维护定时器记录失败并等待下次执行，不影响 Agent 请求。

`MASTRA_OBSERVABILITY_MAX_TRACES` 配置保留上限，默认 `10000`，必须为正整数。清理间隔固定为 1 小时；首次清理在 Agent 启动 1 分钟后执行，用于回收重启前积压的数据。定时器使用 `unref()`，且上一次未结束时跳过本次执行。

### 测试与验收

- 单例测试确认 Observability 已注册，并使用现有 storage。
- maintenance 单元测试覆盖：未超过上限不删除、超过上限删除最旧已完成 trace、跳过 running trace、分批删除、空 domain 安全返回。
- LibSQL 集成测试确认 trace 与关联 span 被持久化，清理后 root trace 和子 span 一起删除，会话数据不受影响。
- 浏览器验收：运行 Agent 后在 Studio Observability 中看到 trace；敏感字段显示为脱敏值。
- 验证命令：Agent 测试、Web 测试、Desktop 测试、`pnpm typecheck`、`pnpm format:check`。
