---
trigger: always_on
---
- 执行开发流程时，优先考虑采用 superpowers 流程（除非用户明确说明不使用 superpowers 流程），流程的定义参考 .qoder/skills/using-superpowers/SKILL.md
- 采用 superpowers 流程时，默认使用 Inline Execution 模式；除非我在当次指令中明确要求使用 subagent-driven-development 模式，否则不要使用。默认不使用 worktree 模式，除非我在当次指令中明确要求使用 worktree 模式。
- 采用 superpowers 流程执行一次完整的 plan 开发时，plan 内部的每个 task 执行一次 commit（避免单次 commit 变更内容太多）；如果只是用户单次的指令，而非完整 plan 流程，则不要主动提交 commit，因为用户可能还希望继续加入其它改动。