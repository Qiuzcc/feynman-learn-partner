# Superpowers 架构治理与 Web 架构说明

**目标** 将已确认的架构决策贯穿开发流程，保留项目特有的约束。按原计划编号继续执行第 2 至 4 项。

**架构** 入口技能提供共享参考。各阶段按需读取，任务简报传递计划约束。Web 文档描述本项目的具体实现。

**技术栈** Markdown、Bash、POSIX awk。使用当前工作区内联执行，每项独立提交。

**规格** 本次会话确认的方案 A、L1 至 L3 权限分级、Web 架构文档范围及下列验收条件。

## 全局约束

- 保留已完成的第 1 项触发规则变更，独立处理后续任务。
- 不调整业务源码、自动化架构检查、白名单或 CI，不创建模块级 AGENTS.md。
- 通用规则只在技能中定义。Web 的现状、设计目标和历史例外分别说明。

## 审查重点

关注任务简报丢失约束、旧计划兼容性、代码示例被当作标题、未授权扩展依赖和把规划中的规则误报为已生效。

### Task 2：共享架构规范

- [x] 在 `.agents/skills/using-superpowers/references/architecture.md` 集中定义七个主题和权限分级，供后续技能引用。
- [x] 用局部修复、结构调整、未授权及已授权的跨模块依赖场景复核决策。检查 Markdown 格式，提交规范与计划。

### Task 3：开发阶段与任务简报

- [x] 先为 `.agents/skills/subagent-driven-development/scripts/task-brief` 增加端到端用例，确认遗漏全局约束的现象。保留原有参数、状态码、任务隔离和无约束计划行为。
- [x] 连接入口、设计、计划、内联与委派执行、调试、TDD、验证和审查技能，校正冲突裁决和审查模板。
- [x] 运行 `bash .agents/skills/subagent-driven-development/tests/task-brief.sh`，检查简报与共享引用，提交技能变更。

### Task 4：Web 架构说明

- [x] 核对源码、实际依赖边和现有检查，编写 `apps/web/ARCHITECTURE.md`，精简 `apps/web/AGENTS.md`。
- [x] 检查文档路径与数据流，运行 `pnpm --filter web check:deps`，提交 Web 文档。
