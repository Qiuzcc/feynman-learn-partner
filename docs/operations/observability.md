# PostgreSQL 观测验证

[自托管](self-hosting.md)默认设置 `BACKEND_OBSERVABILITY_ENABLED=false`，不初始化观测域、导出器和清理任务。生产环境先完成 R02 复核，再显式启用并重建 Agent。关闭开关不会删除既有信号或备份。

## 观测容量验证（R01）

仅在专用测试环境有足够数据、索引、WAL 和临时空间时运行。禁止向开发库、日常测试卷或线上库灌入样本。

本机已缓存 `postgres:17`、Docker 使用本地 Unix socket、主机和 Docker 数据盘各有至少 40 GiB 可用空间时，在仓库根目录运行下列命令。该命令单独执行，不随普通测试运行。每次创建一次性 PostgreSQL、独立双库和随机 schema，使用回环随机端口，正常退出或收到中断信号时停止并自动删除容器和匿名卷。请勿与其他压力测试并行。

```sh
pnpm --filter agent exec tsx scripts/capacity-load.ts --isolated-10gib
```

输出按基线、灌数、受保护、清理四段记录并发业务探针的写后读次数、错误数、p95 和 p99（毫秒）。核对 `before`、`after` 字节数、`stalled` 对应告警和退出码。脚本使用约 128 KiB 的单条合成载荷，模拟跨分区关联和大字段存储。小事件高基数场景需按实际部署的分布另测。

1. 复用 [容量集成测试](../../apps/agent/tests/integration/observability/capacity.integration.ts) 的临时 schema 和历史分区。保留跨分区的活动 span、trace 和 run 关联，另建可清理的历史数据。先测量并行业务读写的基线延迟（p95、p99）与错误率。
2. 分批写入合成 span、metric、log，直至三类表合计实际占用超过 10 GiB。对各叶分区去重后汇总 `pg_total_relation_size(oid)`，使用 bigint 记录字节数，包含索引和 TOAST，不沿用小样本的 int 转换。记录各分区边界和活动关联的标识、数量。
3. 保持相同业务负载，使用正式阈值（10 GiB、目标 80%）和 2 秒查询超时调用 `cleanCapacity`。记录耗时、超时、清理前后字节数与分区、业务延迟和错误率。确认清至 8 GiB 以内且活动关联完整。另测仅剩受保护分区仍超限的情形，须返回 `stalled` 并告警，无误删。
4. 停止造数，确认本轮的临时容器和匿名卷已删除，记录环境版本与脱敏结果。日常回归命名卷不参与实载测试，无需清理。未执行、超时、误删、无告警或业务受损时，保持 R01 开放并阻止正式切换。

## 观测访问复核（R02）

1. 在隔离测试环境运行 `pnpm db:test:up`、`pnpm --filter agent test:mastra-pg`。复核三类信号既保留正常上下文，又遮盖合成凭据。原生导出器仍可能保留正文中的口令，部署时须确认使用项目的 `StudioExporter`。
2. 在目标观测库运行以下只读查询。按实际 schema 调整 `mastra`，核对三张表及其分区、可登录角色、角色继承与授权。业务角色不得有读取权限。对可切换角色、管理员、代理、备份和日志访问另行核对，不能仅凭该查询放行。

```sql
SELECT n.nspname, c.relname, r.rolname
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN pg_roles r
WHERE n.nspname = 'mastra'
  AND c.relkind IN ('r', 'p')
  AND c.relname ~ '^mastra_(span|metric|log)_events($|_)'
  AND r.rolcanlogin
  AND has_database_privilege(r.oid, current_database(), 'CONNECT')
  AND has_schema_privilege(r.oid, n.oid, 'USAGE')
  AND has_table_privilege(r.oid, c.oid, 'SELECT')
ORDER BY 1, 2, 3;
```

3. 核实 Studio 的监听地址、反向代理白名单和访问者身份。隔离验证入口只接测试库，不公开到业务域名。确认快照、导出、备份、恢复副本及解密权限的持有人。按 D02 将上下文和工具正文视为私人内容。
4. 用受控样本经目标后端产生三类信号，确认敏感字段、请求头和正文中的测试凭据在落库前遮盖。由有权人员就地抽查获准样本，只记录版本、覆盖范围、授权结论和复核日期。无样本、存在明文或权限不明时，保持 R02 开放，不启用生产观测。
