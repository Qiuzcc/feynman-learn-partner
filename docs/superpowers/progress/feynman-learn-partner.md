# Feynman Learn Partner 架构升级进度

**Living · 2026-12-17** · [架构设计](../specs/2026-12-16-feynman-learn-partner-architecture-design.md)

**Phase 7 · 切换与清理**　[PR #8](https://github.com/Qiuzcc/feynman-learn-partner/pull/8) 已于 2026-12-17 合入。基于 `93e4725` 在 `codex/phase-7-postgres-cutover` 执行[设计](../specs/2026-12-17-phase-7-postgres-cutover-design.md)和[计划](../plans/2026-12-17-phase-7-postgres-cutover.md)。代码已切至独立 PostgreSQL 后端，未正式切换数据或部署。

**下一步**　独立审查发现的五项问题已修复，待按单个 PR 交付。R04、R01 仍阻止正式切换，R02 阻止生产观测启用。

## Phase 7 验收

- **基线**　`93e4725` 上独立后端 20/20。测试仅使用 `feynman-learn-partner-test`（127.0.0.1:5433）、合成账户与回环供应商替身。
- **本地入口**　[调试指南](../../operations/local-development.md)列出配置、迁移与双端命令。新库从空库初始化，重新注册并配置模型与搜索，不导入旧数据或密钥。
- **回退**　按[离线规程](../../operations/legacy-recovery.md)保留各来源匹配版本与独立备份。放行前失败可停新服务再恢复旧版。开放新写入后无反向同步。
- **7.1** `d3e9ce5`　合成 WAL 缺失、附件篡改均拒绝，恢复副本完整性、标记、附件与原件摘要通过。未操作真实数据。
- **7.2** `a23d6c3`　配置 7 项、源码与独立 ESM 产物的注册开关、重启登录及设置读取通过。#7 M2 缺省端口在本地拒绝。
- **7.3** `31d9230`　[测试去向](phase-7-test-coverage.md)已核对。Vitest 对照 467 → 472（排除旧导入），后端 22/22、Mastra PG 19/19，标题持久化在 PG 复验通过。
- **7.4** `be9af0b`　旧入口和仓储已清理，冻结安装及依赖图核验通过。全仓类型、Agent 181/181、后端 22/22 和构建冒烟通过。
- **7.5** `53eb6fa`　临时配置验证 `dev`、`dev:agent` 和 `dev:backend`。独立用户目录运行 `dev:desktop`，离线重连、登录、重启恢复同一账户通过。首轮关闭测试外壳时并行命令报退出码 1，复验未重现，端口均已释放。Studio 及三信号冒烟通过。
- **整分支审查**　修复开发命令启动失败后驻留、文档搜索误用通配符、保存重试时间漂移、批量模型错误明细缺失和自定义模型无效推理级别仍发请求。实测缺密钥时根命令退出并释放 Web 端口，修改源码可重启后端。

### 本地回归

- macOS 15.7.4 arm64，Node 26.8.1、pnpm 11.28.5、Docker 29.7.2。类型、构建和合成密钥扫描通过。单元测试 Agent 181、Web 586、Desktop 19，均通过。
- 双库权限、重复迁移、重建保卷 1/1，Mastra PG 19/19。身份测试首次因当前毫秒的过期边界失败，显式设置到过去后连续两次 6/6。审查后后端 24/24 无跳过，独立产物与身份冒烟（Chromium 160、Electron 45.7.0）通过。
- `smoke:client` 修复前 `run-f5sBTO/result.json`、修复后 `run-B1EynB/result.json` 均为 `passed`。Chromium 153、Electron 45.7.0 在两套服务通过 V1–V6，游客零业务请求、换户与同邮箱换服务隔离、非空会话恢复、任务续办、离线重连均通过。DMG 核对 566 个文件，未内置后端。

## 剩余路线

| 阶段 | 放行条件 |
| --- | --- |
| 7 切换与清理 | 代码审查与 PR 合入。正式切换另需 R04、R01，观测启用前需 R02 |
| 8 自托管 | 干净克隆配置后一键启动，容器重建与恢复演练通过 |
| 9 云部署 | 应用与数据库分离，完成 HTTPS、备份恢复、监控和资源限制验收 |

## 待处理与复核点

| 编号 | 未结事项及关闭条件 |
| --- | --- |
| R04 | 旧路径已清理，合成恢复通过。正式切换前仍需逐来源停写、备份并验证恢复，含 WAL 与文档，未核验不放行 |
| R01 | 仅验证缩小阈值。正式切换前按[实载规程](../../operations/legacy-recovery.md#正式切换前的观测容量验证r01)验证 10 GiB 清理、2 秒查询超时和业务影响 |
| R02 | Studio 导出三信号的合成凭据已遮盖，保留上下文与工具正文。原生导出对照仍保留模拟口令。测试库业务角色无权连接观测库，观测角色和管理员可读。正式启用前复核实际样本、授权、Studio 与备份访问范围 |
| #7 M1 | 已延期。12 月 17 日复查 PR 仍未找到原审查内容，待核实 |
| #7 M2 | 本地已验证拒绝缺省端口与端口 0。Phase 8 复核反代及外部地址 |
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
