# ECS 生产配置增量同步实现计划

> **面向代理式工作者：** 必需子技能：使用 superpowers:executing-plans 在当前工作区执行。步骤使用复选框跟踪。

**目标：** 支持从本机检查和增量补齐生产配置。

**架构：** 两个命令共用一个脚本。SSH 传入脚本和模板，生产文件只在 ECS 上读取和合并。

**技术栈：** Python 3.6+ 标准库、SSH、pnpm。

**规格：** [生产环境变量同步设计](../specs/2026-12-24-production-env-sync-design.md)

## 全局约束

沿用 `DEPLOY_HOST`（默认 `aliyun`）和 `/opt/feynman/.env.production`。仅处理权限为 0600 的普通文件。保留初始化和发布流程，不重启。仅使用本地模拟环境验收。

## 审查重点

Task 1 验证显式空值及自定义行原样保留、输出不泄密、异常配置拒写、锁冲突及备份失败保护、重复同步无副作用。

---

### Task 1：交付生产配置检查与增量同步命令

**文件** 新建 `docker/production/env_sync.py` 和 `docker/production/test_env_sync.py`，修改 `package.json` 和 `docs/tech/cloud-deployment.md`。

**接口** `pnpm production:check` 对齐返回 0、缺项返回 1。`pnpm production:sync` 成功返回 0。错误返回其他非零值。

- [x] 在临时目录模拟 SSH，覆盖真实命令入口。验证缺项标记、保密和两次同步结果。
- [x] 增加异常用例，验证核心字段缺失、无效语法、权限、链接、锁和备份失败时原文件不变。
- [x] 运行 `python3 -B -m unittest discover -s docker/production -p test_env_sync.py`，确认命令缺失导致失败。
- [x] 实现只读检查和加锁追加，独立备份后原子替换。注册两个入口并复跑测试，预期全绿。
- [x] 更新部署手册，核对退出码、恢复和手动生效步骤。
- [x] 运行 `(cd docker/production && python3 -B -m unittest discover)` 和 `git diff --check`，预期均通过。核对变更范围。
- [x] 提交 `feat(deploy): 增加生产环境变量检查与增量同步命令`。
