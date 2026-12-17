# Feynman Learn Partner 架构升级进度

**Living · 2026-12-17** · [架构设计](../specs/2026-12-16-feynman-learn-partner-architecture-design.md) · [本地调试](../../operations/local-development.md) · [观测验证](../../operations/observability.md)

**当前**　Phase 7.1 已合入 `main`。Phase 8 [单机自托管](../../operations/self-hosting.md)已在本地实现，分支 `feat/phase-8-self-hosting`，基线 `b2eb199`。

**下一步**　Phase 8 单独提 PR。参见[设计](../specs/2026-12-17-phase-8-self-hosting-design.md)与[执行记录](../plans/2026-12-17-phase-8-self-hosting.md)，尚未合入或部署。

## 剩余路线与放行条件

- **S3 / #7 M2 待验**　按用户决定，待有受信证书后验证标准 443、内部 4111、Web 与打包 Desktop 的 HTTPS 登录和 SSE。公网证书签发和续期另验。
- **R02 生产观测**　启用前须在目标环境[复核脱敏样本和访问权限](../../operations/observability.md#观测访问复核r02)，包括 Studio 和备份。未通过不得启用。
- **Phase 9 云部署**　应用与数据库分离，完成 HTTPS、备份恢复、监控和资源限制验收。

## 本地回归

- **Phase 8**　S1、S2、S4 通过。干净副本一键启动、受控首账户、同卷重建、新卷恢复及旧会话失效均已验证。S3 回环 HTTP 双端一次登录超时，后续两轮通过（`run-K2ixGk`、`run-ROixoW`）。
- **S5 通过**　类型检查、构建、单测 807/807、双库 1/1、Mastra PG 19/19、身份 6/6、后端 27/27、自托管 6/6 与双服务 V1–V6（`run-EfNzva`）通过。开发热更新与双端登录已验证，本轮临时项目已清理。
- **Phase 7.1**　合入前类型检查、构建、单测 788/788、Mastra PG 19/19、后端 24/24、Chromium 与 Electron 双服务 V1–V6（`run-GCyLu5`）通过。合入树与 `90bb3bc` 一致。
- **R01 通过**　PostgreSQL 17.12 实载超过 10 GiB，受保护时告警，释放关联后 150 ms 清至 6.67 GiB。活动链完整，无超时或业务读写错误。集中灌数时 p99 从 2.21 升至 86.18 ms，清理期间为 1.32 ms（仅 22 对读写）。临时容器和匿名卷已清除。
- **R02 本地通过**　三类信号已验证凭据遮盖。测试库仅观测角色和管理员可读，Studio 仅监听 `127.0.0.1:4199`。
- **Phase 7**　合入前单测 786/786、双库重建保卷、身份 6/6、后端 24/24 和 V1–V6（`run-B1EynB`）通过。合入树与 `2ea32c2` 一致。[测试对照](phase-7-test-coverage.md)

验证范围为 macOS ARM64、隔离 PostgreSQL、合成账户及本机或容器内供应商替身。

## 已合入阶段

| Phase | PR / 合入提交 | 验收结论 |
| --- | --- | --- |
| 0 命名 | [#2](https://github.com/Qiuzcc/feynman-learn-partner/pull/2) / `e2679aa` | 项目、服务和桌面包标识统一 |
| 1 双库 | [#3](https://github.com/Qiuzcc/feynman-learn-partner/pull/3) / `5d7f249` | 权限隔离、重复迁移、重建保卷 |
| 2 存储 | [#4](https://github.com/Qiuzcc/feynman-learn-partner/pull/4) / `99e27d4` | 业务恢复、三类信号持久化 |
| 2.1 观测 | [#5](https://github.com/Qiuzcc/feynman-learn-partner/pull/5) / `024fe39` | 故障降级、局部脱敏、分区保护 |
| 3 认证 | [#6](https://github.com/Qiuzcc/feynman-learn-partner/pull/6) / `3ac8ff8` | 双端登录、刷新、撤销、退出和 SSE，R03 关闭 |
| 4–5 多用户后端 | [#7](https://github.com/Qiuzcc/feynman-learn-partner/pull/7) / `99af292` | 用户隔离、凭据加密、文档幂等、并发互斥和 Workflow 恢复 |
| 6 双端接入 | [#8](https://github.com/Qiuzcc/feynman-learn-partner/pull/8) / `93e4725` | 换户与换服务隔离、离线重连、非空会话恢复，R05 关闭 |
| 7 后端切换 | [#9](https://github.com/Qiuzcc/feynman-learn-partner/pull/9) / `51e2bb3` | 统一独立 PostgreSQL 后端，移除 LibSQL 和全局设置 |
| 7.1 遗留项收尾 | [#10](https://github.com/Qiuzcc/feynman-learn-partner/pull/10) / `b2eb199` | 10 GiB 实载、观测脱敏、客户端存储受限提示与重试恢复通过本地验证 |

## 生效决策

与早期设计冲突时，以本节为准。

- **D01 / D06**　同一 PostgreSQL 实例分业务库和观测库，角色与连接池独立。旧版开发数据及备份已清除，不迁移。备份恢复仅针对新系统。
- **D02–D04**　保留上下文与工具正文，凭据仅局部遮盖。三类信号共享 10 GiB，每 5 分钟检查，超限清至 80%，无法安全清理则告警。业务初始化失败即报错，观测故障退避重试，可丢弃离线信号，不回写业务库。
- **D07**　线程与 Workflow 各持 5 分钟租约，每分钟续约，写入校验代次。崩溃后待租约到期再对账，不重放结果不确定的外部调用。
- **D08**　删除模型时事务内终止未完成任务并标记失败，清空失效引用并保留用户归属。删除文档后保留完成标记。
- **D09**　双端按需登录，Desktop 通过环境变量指定服务，重启后验证服务隔离。
- **D05 / D10**　按 [项目规则](../../../AGENTS.md) 原地内联执行完整计划，每任务一次提交，整分支独立审查，单 PR 不自动合并。

全部阶段合入、阻塞清零且遗留项有去向后，在原路径记录归档日期、版本与验收依据，确认 `main` 已含 `Archived` 标记。
