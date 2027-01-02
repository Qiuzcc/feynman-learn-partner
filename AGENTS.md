# 项目规则

## 开发流程

### 按任务意图启用 Superpowers

先在此处按用户期望的交付结果判断。每个新任务独立判断，阅读量、工具调用次数和任务复杂度不决定是否启用。

- 优先遵从用户明确要求启用或跳过 Superpowers 的指令。单独点名子技能时只用该技能。
- 自动启用仅限实质性软件开发，包括功能实现、针对具体改动的设计或实施计划、重构、故障排查、测试开发和代码审查。排障和审查即使只读也适用。
- 项目学习、源码导读、架构理解、流程追踪、历史分析、技术咨询、方案比较、技能讨论和知识整理默认不启用。仅调整文案、拼写、格式或局部样式且不改变行为时也不启用。
- 未启用时，无需读取或提及 Superpowers 入口来确认规则。可直接回答或独立使用匹配的技能，例如用 `understanding-codebase` 讲解项目。
- 讨论转入实质性开发时，从该步起启用。仅在启用后读取 [Superpowers 入口](.agents/skills/using-superpowers/SKILL.md) 选择子技能。

### 执行与提交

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

## 补充说明

我是一个全栈开发新手，如果我的指令中存在不妥的地方，请及时指正。
