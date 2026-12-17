# Agent 目录重构执行计划

按[方案 B](../specs/2026-12-17-agent-structure-design.md)在当前工作区内联执行，每项独立提交。命令从仓库根执行。

1. refactor(agent): 分离 PostgreSQL 存储、观测与隔离 Studio
   - 将 pg-validation 拆为 src/mastra/storage/postgres.ts、src/observability/{lifecycle,exporter,capacity}.ts、dev/studio 和 tests/integration/{mastra,observability}。
   - 共用存储工厂和导出配置，去掉原生库缺陷复现，更新容量脚本和运维引用。
   - 运行 pnpm --filter agent typecheck、test:mastra-pg，确认正式链路不引入模拟模型。
2. refactor(agent): 拆分 API、业务服务与运行时并迁移后端测试
   - 移动 backend、server、config.ts、mastra 模型与记忆模块，按设计更新 import、构建入口、Docker 挂载及测试路径。
   - 运行 pnpm --filter agent test、build、test:backend，检查三项产物和开发启动。
3. refactor(agent): 统一认证入口并清理升级验证代码
   - 迁移 identity-validation，删除验证服务与重复初始化脚本，认证回归走正式 API。更新开发说明及目录约束。
   - 运行 test:identity、smoke:built、类型检查、单测和目录检查。检查 Git 差异，确认未变更数据库和云部署。

- 任务 1 验收通过。类型检查通过，双库回归 16/16。移除默认导出器泄露正文、原生初始化阻塞与默认导出器断连报错三项第三方行为复现，保留项目脱敏、恢复、分区与读写测试。
- 任务 2 验收通过。全仓类型检查、单测 807/807、后端 27/27、Agent 构建及独立 Studio 冒烟通过。新增 src/cli 存放随镜像构建的首用户和恢复校验入口，保留构建产物名。
- 任务 3 验收通过。认证 6/6、容器重建 1/1、构建后启动、全仓类型检查、构建和单测 807/807 通过。删除只在测试服务提供的 /identity-stream、临时首用户命令和配套 Electron 验证壳。正式身份接口、会话 Cookie 属性和服务重启保留回归覆盖。
