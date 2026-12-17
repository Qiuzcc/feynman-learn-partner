# 旧版数据离线恢复

仅用于切换窗口和回退。新业务库从空库初始化，重新注册和配置密钥。不要让新后端连接旧库。

## 正式切换检查表

- [ ] 给每个开发服务、旧 Desktop 安装分别编号，记录实际版本、提交、安装包、Node 与锁文件。按旧版 `src/mastra/storage-url.ts` 从工作区根解析 `MASTRA_STORAGE_URL`（默认 `data/mastra.db`）。核对 `data/knowledge-docs` 和自定义附件目录。非本地文件库应暂停并另定快照流程。
- [ ] 按旧应用的实际产品名和数据目录菜单核实每份 Electron `userData`。参考 `git show 99af292:apps/desktop/electron/settings.ts`，核实 `data/mastra.db`、`knowledge-docs/`、`settings.json` 和 `logs/agent.log`。配置及密钥另行加密保管，日志只记录位置。不得只备份当前版本的目录。
- [ ] 关闭旧窗口和后台服务、定时任务与自动重启。用 `lsof` 检查主库与伴随文件，核实无写入者。确认两份副本及恢复操作所需空间。路径不明、权限不足或源发生变化时中止并重新核查。
- [ ] 在仓库外受控存储建立独立空目录。逐个来源保存主库、存在的 `-wal`、`-shm`、`-journal` 与文档全部层级。记录源到归档的路径映射。解析真实路径，拒绝重叠、覆盖、越界路径、符号链接和特殊文件。每份清单仅含相对路径、字节数与 SHA-256，存于数据树外并限制访问。复制前后比对源、备份和独立恢复目录清单，差异为零方可打开恢复副本。
- [ ] 仅在恢复副本执行 `PRAGMA integrity_check`，预期 ok。用匹配旧版和隔离配置在断网环境加载，核对代表性会话、消息、设置、文档计数与附件可读性。复核源和备份摘要，离线只读保管。记录日期、来源编号、验证人和脱敏结论，缺来源或缺证据时保持 R04 开放。
- [ ] 放行前失败时停止新服务，保留新库现场。先在隔离目录复核旧版和备份，再由操作者还原原路径、权限和原配置，确认单一写入者后启动旧版。放行后优先修复或恢复 PostgreSQL，无反向同步，可能丢失新数据的回退须另行确认。

## 合成演练

以下命令仅创建临时文件。两次负例必须被清单拒绝，完整恢复必须读取 WAL 标记和附件。退出子进程模拟尚未合并的 WAL。不要将真实路径代入。

```bash
set -eu
umask 077
work=$(mktemp -d)
python3 - "$work" <<'PY'
from pathlib import Path
import hashlib, json, os, shutil, sqlite3, subprocess, sys

root = Path(sys.argv[1]).resolve()
source = root / "source"
source.mkdir()
(source / "knowledge-docs").mkdir()
(source / "knowledge-docs/probe.md").write_bytes(b"phase7")
subprocess.run([sys.executable, "-c", """
import sqlite3, os
db = sqlite3.connect("probe.db")
db.execute("PRAGMA journal_mode=WAL")
db.execute("PRAGMA wal_autocheckpoint=0")
db.execute("CREATE TABLE probe(marker TEXT)")
db.execute("PRAGMA wal_checkpoint(TRUNCATE)")
db.execute("INSERT INTO probe VALUES ('phase7')")
db.commit()
os._exit(0)
"""], cwd=source, check=True)
assert (source / "probe.db-wal").stat().st_size > 0

def manifest(tree):
    rows = []
    for path in sorted(tree.rglob("*")):
        if path.is_symlink() or not (path.is_file() or path.is_dir()):
            raise ValueError("unsupported file")
        if path.is_file():
            rows.append((str(path.relative_to(tree)), path.stat().st_size,
                         hashlib.sha256(path.read_bytes()).hexdigest()))
    return rows

expected = manifest(source)
(root / "manifest.json").write_text(json.dumps(expected))
for case in ("missing-wal", "changed-doc"):
    copy = shutil.copytree(source, root / case)
    if case == "missing-wal":
        (copy / "probe.db-wal").unlink()
    else:
        (copy / "knowledge-docs/probe.md").write_bytes(b"phaseX")
    result = subprocess.run([sys.executable, "-c",
        "import sys; sys.exit(int(sys.argv[1] != sys.argv[2]))",
        json.dumps(expected), json.dumps(manifest(copy))])
    assert result.returncode == 1
    print(case, "rejected")

backup = shutil.copytree(source, root / "backup")
assert manifest(backup) == expected
restored = shutil.copytree(backup, root / "restore")
assert manifest(restored) == expected
db = sqlite3.connect(restored / "probe.db")
assert db.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
assert db.execute("SELECT marker FROM probe").fetchall() == [("phase7",)]
assert (restored / "knowledge-docs" / "probe.md").read_bytes() == b"phase7"
db.close()
assert manifest(source) == manifest(backup) == expected
print("recovery OK")
PY
```

## 正式切换前的观测容量验证（R01）

此项独立于旧库恢复演练。仅在专用测试环境有足够数据、索引、WAL 和临时空间时运行。禁止向开发库、日常测试卷或线上库灌入样本。

1. 复用 [容量集成测试](../../apps/agent/src/pg-validation/capacity.integration.ts) 的临时 schema 和历史分区。保留跨分区的活动 span、trace 和 run 关联，另建可清理的历史数据。先测量并行业务读写的基线延迟（p95、p99）与错误率。
2. 分批写入合成 span、metric、log，直至三类表合计实际占用超过 10 GiB。对各叶分区去重后汇总 `pg_total_relation_size(oid)`，使用 bigint 记录字节数，包含索引和 TOAST，不沿用小样本的 int 转换。记录各分区边界和活动关联的标识、数量。
3. 保持相同业务负载，使用正式阈值（10 GiB、目标 80%）和 2 秒查询超时调用 `cleanCapacity`。记录耗时、超时、清理前后字节数与分区、业务延迟和错误率。确认清至 8 GiB 以内且活动关联完整。另测仅剩受保护分区仍超限的情形，须返回 `stalled` 并告警，无误删。
4. 停止造数，核对并仅清除本轮创建的临时 schema，记录环境版本与脱敏结果。未执行、超时、误删、无告警或业务受损时，保持 R01 开放并阻止正式切换。
