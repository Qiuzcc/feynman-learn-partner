# 项目规则

## 开发流程

- [Superpowers 流程](.agents/skills/using-superpowers/SKILL.md) 的触发范围和技能选择由入口技能统一定义。
- 默认在当前工作区使用 Inline Execution。仅当用户在本次指令中明确要求时，才启用 subagent-driven-development 或创建 worktree。
- 执行完整计划时，每个任务单独提交一次。处理单次指令时，只有用户明确要求提交才创建 commit。

## 原型存放

原型图和可交互 HTML 原型统一放在项目根目录下的 `docs/superpowers/prototypes/`。

## 分支命名

开发分支采用 `<type>/<description>` 格式。按改动目的选用与提交规范一致的语义化前缀，例如 `feat/account-settings`、`fix/session-expiry`、`refactor/agent-structure`。

## 提交规范

- 使用 Conventional Commits 格式 `<type>(<scope>): <subject>`。
- `type` 可选 `feat`、`fix`、`docs`、`style`、`refactor`、`perf`、`test`、`build`、`ci`、`chore`、`revert`。
- `scope` 可省略，用于标注受影响的模块或包，如 `web`、`agent`、`desktop`、`chat`。
- 破坏性变更使用 `!` 标记，如 `feat(api)!: 调整会话响应结构`，或在 footer 写明 `BREAKING CHANGE: ...`。
- `type` 和 `scope` 使用英文，主题优先用中文简述改动，末尾不加句号。仅在需要解释原因、影响范围或注意事项时补充中文分条正文。
