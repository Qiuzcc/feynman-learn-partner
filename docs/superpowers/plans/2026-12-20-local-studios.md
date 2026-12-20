# 本地 Mastra Studio 分库实现计划

**目标** 在两个终端同时查看业务会话与观测记录。

**架构** 根目录和 agent 包的 package.json 提供两个命令。dev/studio-local/index.ts 只加载目标连接，service.ts 组合对应的存储域与访问限制。

**技术栈** Mastra CLI、MemoryPG、Hono、node:test。

**规格** [本地分库设计](../specs/2026-12-20-local-studios-design.md)

## 全局约束

仅修改本地开发工具和测试、文档。复用现有依赖，隔离运行目录，禁止业务写入。

## 审查重点

检查并发锁、跨域请求、写操作、不同用户的会话和非目标库缺失时的行为。

## 任务 1 分库查看

- [x] 在 tests/integration/observability/local-studio.integration.ts 写入测试会话和消息，验证 Agent 查询、删除拦截与来源限制，先确认失败。
- [x] 按规格实现两个入口，验证原观测查询与新业务查询，运行 pnpm typecheck:agent。
- [x] 同时启动两个命令并检查 HTTP 响应，更新 README.md 并核对差异。
