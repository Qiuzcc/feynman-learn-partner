---
trigger: always_on
---
- 执行开发流程时，优先考虑采用 superpowers 流程（除非用户明确说明不使用 superpowers 流程），流程的定义参考 .qoder/skills/using-superpowers/SKILL.md
- 采用 superpowers 流程时，默认使用 Inline Execution 模式；除非我在当次指令中明确要求使用 subagent-driven-development 模式，否则不要使用。默认不使用 worktree 模式，除非我在当次指令中明确要求使用 worktree 模式。
- 合并分支回主分支（main）时，默认使用 `git merge --no-ff` 生成合并提交以保留分支拓扑；除非我在当次指令中明确要求快进合并。