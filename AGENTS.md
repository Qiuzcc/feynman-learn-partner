# 项目规则

## 开发流程

- 执行开发流程时，优先考虑采用 superpowers 流程（除非用户明确说明不使用 superpowers 流程），流程的定义参考 .agents/skills/using-superpowers/SKILL.md
- 采用 superpowers 流程时，默认使用 Inline Execution 模式；除非我在当次指令中明确要求使用 subagent-driven-development 模式，否则不要使用。默认不使用 worktree 模式，除非我在当次指令中明确要求使用 worktree 模式。
- 采用 superpowers 流程执行一次完整的 plan 开发时，plan 内部的每个 task 执行一次 commit（避免单次 commit 变更内容太多）；如果只是用户单次的指令，而非完整 plan 流程，则不要主动提交 commit，因为用户可能还希望继续加入其它改动。

## 原型存放

- 本项目的原型图（包括可交互的 HTML 原型）统一存放在项目根目录下的 `docs/prototypes/` 中。

## 提交规范

- 所有 commit message 使用 Conventional Commits 规范：`<type>(<scope>): <subject>`
  - type 取值：feat、fix、docs、style、refactor、perf、test、build、ci、chore、revert
  - scope 为可选项，用于标注受影响的模块或包（如 web、agent、desktop、chat）
  - breaking change 使用 `!` 标记（如 `feat(api)!: ...`）或在 footer 中写 `BREAKING CHANGE: ...`
- commit message 的语言优先使用中文（type、scope 等标识符保持英文），subject 简明描述改动内容，不以句号结尾
- body 仅在需要说明改动原因、影响范围或注意事项时补充，使用中文分条描述
