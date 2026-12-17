# Feynman Learn Partner 架构升级进度

**Living · 2026-12-17** · [架构设计](../specs/2026-12-16-feynman-learn-partner-architecture-design.md)

**Phase 7 · 切换与清理（执行中）**　[PR #8](https://github.com/Qiuzcc/feynman-learn-partner/pull/8) 于 2026-12-17 16:33（上海时间）合入 `main`。合入提交 `93e4725` 与分支末次提交 `4a7f7c2` 的文件树一致，已从该基线创建 `codex/phase-7-postgres-cutover`。

**下一步**　已确认 [Phase 7 设计](../specs/2026-12-17-phase-7-postgres-cutover-design.md) 和 [执行计划](../plans/2026-12-17-phase-7-postgres-cutover.md)，按 7.1–7.5 内联执行。旧 LibSQL 入口仍在，未执行正式切换或部署。

## Phase 7 准备

- **切换前基线**　2026-12-17 在 `93e4725` 上使用隔离 PostgreSQL（5433）执行 `pnpm --filter agent test:backend`，20/20 通过。切换后需重跑。
- **入口**　根目录 `dev`、`dev:agent` 仍调用 `mastra dev`。独立后端入口为 `apps/agent/src/backend/main.ts`，示例配置缺少认证、加密和服务来源设置。
- **依赖**　新后端仍复用 `mastra/` 和 `server/` 下的模型、记忆与文档逻辑。清理时保留共享能力，逐项替换依赖 LibSQL 的测试。
- **数据**　旧库存在 WAL 和关联文档。正式切换前按[切换与回退](../specs/2026-12-16-feynman-learn-partner-architecture-design.md#切换与回退)停写、备份并验证恢复。新库从空库初始化，不导入旧记录或密钥。

- **7.1**　合成 WAL 缺失、附件篡改均拒绝，恢复副本完整性、标记、附件与原件摘要通过。未操作真实数据。

- **7.2**　配置 7 项、源码与独立 ESM 产物的注册开关、重启登录及设置读取通过。#7 M2 缺省端口在本地拒绝。

- **7.3**　[测试去向](phase-7-test-coverage.md)已核对。Vitest 对照 467 → 472（排除旧导入），后端 22/22、Mastra PG 19/19，标题持久化在 PG 复验通过。

- **7.4**　旧入口和仓储已清理，冻结安装及依赖图核验通过。全仓类型、Agent 181/181、后端 22/22 和构建冒烟通过。

## 剩余路线

| 阶段 | 放行条件 |
| --- | --- |
| 7 切换与清理 | 真实 PostgreSQL 回归通过，移除 LibSQL 依赖、旧导入入口和测试夹具 |
| 8 自托管 | 干净克隆配置后一键启动，容器重建与恢复演练通过 |
| 9 云部署 | 应用与数据库分离，完成 HTTPS、备份恢复、监控和资源限制验收 |

## 待处理与复核点

| 编号 | 未结事项及关闭条件 |
| --- | --- |
| R04 | Phase 7 完成备份恢复验证和旧路径清理。旧入口仍使用全局设置和 LibSQL，清理前不开放多用户访问 |
| R01 | 正式切换前补做 10 GiB 实载清理，记录 2 秒查询超时和业务影响。目前仅验证缩小阈值 |
| R02 | 正式启用观测前复核正文脱敏样本与访问权限 |
| #7 M1 | 已延期。12 月 17 日复查 PR 仍未找到原审查内容，待核实 |
| #7 M2 | Phase 8 验证 `BACKEND_BASE_URL` 缺省端口时可能绑定端口 0 的问题 |
| 存储提示 | 非阻塞。本机存储受限时继续锁定私人内容，后续区分存储限制与网络故障 |

## Phase 6 验收

[设计](../specs/2026-12-17-phase-6-client-integration-design.md) · [计划](../plans/2026-12-17-phase-6-client-integration.md) · [PR #8](https://github.com/Qiuzcc/feynman-learn-partner/pull/8) / `93e4725`

- 6.1–6.10 完成。文档确认与恢复竞态修复见 `c4ef7a9`、`52a4782`，整分支审查的 5 项重要问题已修复（`76461b8`）。
- V1–V6 通过，覆盖游客与认证、账户和服务隔离、非空会话恢复（R05 关闭）、设置与文档、Desktop 独立打包和离线重连。仅验证本机 macOS ARM64、隔离 PostgreSQL 和模拟供应商。
- 末次改动 `4a7f7c2` 调整离线提示和开发配置。Web 586 项、类型检查、Desktop 前端构建和浏览器模拟重连通过。该改动后未重跑完整双端冒烟。
- 双端复验命令为 `pnpm db:test:up && pnpm --filter agent smoke:client`，需 Docker、Chromium 和 Electron。

## 已合入与验收依据

2026-12-16 验收记录。#6、#7 合入树分别与 `c23036a`、`3154b26` 一致，合入后未重跑。任务细节见 [Phase 3 计划](../plans/2026-12-16-phase-3-identity.md) 和 [Phase 4–5 联合计划](../plans/2026-12-16-phase-4-5-multi-user-backend.md)。

| Phase | PR / 合入提交 | 验收结论与边界 |
| --- | --- | --- |
| 0 命名 | [#2](https://github.com/Qiuzcc/feynman-learn-partner/pull/2) / `e2679aa` | 项目、服务与 macOS ARM64 包标识一致；非空恢复见 R05 |
| 1 双库 | [#3](https://github.com/Qiuzcc/feynman-learn-partner/pull/3) / `5d7f249` | 开发与测试隔离、跨库拒绝、重复迁移和容器重建保留数据 |
| 2 Mastra PG | [#4](https://github.com/Qiuzcc/feynman-learn-partner/pull/4) / `99e27d4` | 业务恢复、三信号与 Studio 重启可查；原生初始化和遮盖问题转 2.1 |
| 2.1 观测 | [#5](https://github.com/Qiuzcc/feynman-learn-partner/pull/5) / `024fe39` | PG 19/19；降级恢复、局部遮盖、容量与关联保护通过，限制见 R01、R02 |
| 3 认证 | [#6](https://github.com/Qiuzcc/feynman-learn-partner/pull/6) / `3ac8ff8` | PG 6/6；本机 Chromium 与 Electron 登录、刷新、撤销、退出和 SSE 通过。R03 关闭，不外推远端 HTTPS |
| 4 业务数据 | [#7](https://github.com/Qiuzcc/feynman-learn-partner/pull/7) / `99af292` | 用户归属、凭据加密、设置版本冲突与文档幂等保存通过 |
| 5 运行时 | 同 #7 / `99af292` | 双进程验证跨用户隔离、同线程互斥、失代拒写、Workflow 恢复及观测断连降级 |

## 生效决策

与早期设计冲突时，以本节为准。

- **D01** 同一 PostgreSQL 实例分业务库和观测库，角色与连接池独立。已验证 `@mastra/pg` 1.40.1 的 `PostgresStoreVNext`。
- **D02** 保留用户、模型、系统和工具正文，导出前局部遮盖凭据，无法保证全部脱敏。
- **D03** 三类信号共享 10 GiB，每 5 分钟检查，超限时清理至 80%。无安全分区可清时告警，允许暂时超限。
- **D04** 业务初始化失败即报错。观测故障退避重试，允许丢弃离线信号，不回写业务库。
- **D05 / D10** 原地分支、每任务一次提交、整分支独立审查、单 PR 不自动合并。Phase 6 曾改用串行子代理，6.10 恢复内联执行。后续遵循 [AGENTS.md](../../../AGENTS.md)。
- **D06** Phase 4–5 联合交付、分别验收，不迁移旧数据。Phase 6 接入客户端，Phase 7 清理旧路径。
- **D07** 线程与 Workflow 分别使用 5 分钟租约，每分钟续约。记忆、快照和业务写入均校验代次。崩溃后待租约到期再对账，不重放结果不确定的外部调用。
- **D08** 删除模型时在同一事务内终止未完成任务并标记失败、清空失效引用并保留用户归属。文档作为保存凭据，删除后保留完成标记。
- **D09** 双端按需登录，左下角单行入口、无标题认证弹窗、精简账户设置。Desktop 通过环境变量配置服务，重启后验证服务隔离。

## 维护与归档

页首更新当前状态和下一步。合入后按阶段保留验收结论、提交索引及未结事项。全部阶段合入、阻塞清零且遗留项有去向后，原路径记录归档日期、最终版本和验收依据，确认 `main` 已含 `Archived` 标记。
