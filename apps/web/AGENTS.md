# Web 开发约定

- 在 Web 项目开始开发前，阅读 [Web 架构](ARCHITECTURE.md) 中与任务有关的章节。模块职责、允许的依赖方向、状态所有者或协作方式改变时，同步更新该文档，区分现状、目标与历史例外。
- 入口和路由负责应用组装。共享代码不引用功能或入口，其他功能不引用聊天内部实现。调整聊天目录时对照 [chat 职责表](ARCHITECTURE.md#chat-内部边界) 和[现行依赖规则](scripts/architecture/rules.mjs)。
- `src/components/assistant-ui/` 整个模块的生产代码只允许直接依赖模块内部、第三方库、`components/ui/` 和 `lib/utils` 的 `cn`。业务状态、配置与操作由上层注入，类型、常量、样式和重导出同样受限。
- 工作区内的请求、订阅和缓存跟随当前身份及 `Scope`。覆盖切换身份、取消请求和失败恢复等受影响的可观察行为。路由入口改在 `src/routes/`，不要手改生成的 `src/routeTree.gen.ts`。

## 验证

在仓库根目录执行。新增跨模块引用、重导出或移动文件后运行 `pnpm --filter web check:deps`。ESLint 提示直接违规，Web lint 和全量测试均包含依赖图检查。

- 类型检查用 `pnpm --filter web typecheck`。
- 代码规范用 `pnpm --filter web lint`。
- 全量测试用 `pnpm --filter web test`，生产构建用 `pnpm --filter web build`。
