# Web 依赖边界实现计划

> **面向代理式工作者** 使用 superpowers:executing-plans 在当前工作区执行。

**目标** 先建立自动检查，再消除所有已知依赖环。

**架构** 解析源码导入，分别验证文件、功能和 chat 分层图。由共同上层组合业务与视图。

**技术栈** TypeScript、ESLint、Vitest、React。

**规格** [Web 依赖边界](../specs/2026-12-18-web-dependency-boundaries-design.md)

## 全局约束

生产代码包含类型引用，测试夹具不参与分层。保持行为，无新增依赖。单次指令不提交。

## 审查重点

- 相对路径及别名应命中同一目标。
- 类型、重导出和动态导入不得绕过检查。
- 不同文件组成的目录环必须报告具体路径。
- 路由生成代码不应产生虚假的目录环。
- 同时触发模型与并发限制时保留模型提示优先级。

### Task 1：依赖检查

- [x] 在 apps/web/scripts/architecture 添加临时源码夹具测试，验证 checkDependencies(root: string) 返回违规诊断，运行 Vitest 确认失败。
- [x] 在 dependency-graph.ts 和 rules.mjs 实现导入解析、方向判定、分层环检查，接入 apps/web 的 ESLint、package.json 和 AGENTS.md。
- [x] 运行 pnpm --filter web exec vitest run scripts/architecture/dependency-graph.test.ts 通过。用 pnpm --filter web check:deps 确认生产源码检查捕获现有违规。

### Task 2：治理实际依赖

- [x] 用架构检查的失败路径定位问题。在 runtime/conversation-runtime-slot.test.tsx 增加发送限制和优先级回归测试，确认失败。
- [x] 将欢迎区移至 src/components/chat，注册表归入 chat/conversations，HistoryPage 归入 chat/messages。收窄 Context，调整 Assistant、Thread、ModelSelector 和 ContextUsageIndicator 的接口及相关测试。
- [x] 运行 pnpm --filter web check:deps、lint、typecheck、test 和 build，确认架构和行为检查通过。
