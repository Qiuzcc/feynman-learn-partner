---
trigger: always_on
---
- 所有 commit message 使用 Conventional Commits 规范：`<type>(<scope>): <subject>`
  - type 取值：feat、fix、docs、style、refactor、perf、test、build、ci、chore、revert
  - scope 为可选项，用于标注受影响的模块或包（如 web、agent、desktop、chat）
  - breaking change 使用 `!` 标记（如 `feat(api)!: ...`）或在 footer 中写 `BREAKING CHANGE: ...`
- commit message 的语言优先使用中文（type、scope 等标识符保持英文），subject 简明描述改动内容，不以句号结尾
- body 仅在需要说明改动原因、影响范围或注意事项时补充，使用中文分条描述
