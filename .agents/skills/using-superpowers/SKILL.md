---
name: using-superpowers
description: 仅在明确要求使用 Superpowers 或执行实质性软件开发时启用，包括实现功能、为具体改动做设计或实施计划、重构、故障排查、测试开发和代码审查。项目学习、源码导读、架构与流程讲解、历史分析、技术咨询、方案或技能讨论、知识整理和不改变行为的简单文案样式调整均不自动启用。
---

## 启用范围

每个新任务按用户期望的交付结果独立判断，遵循项目规则。用户明确要求使用 Superpowers 或调用 `$using-superpowers` 时启用，要求跳过时遵从。单独点名子技能（如 `$brainstorming`）时只启用该技能。

- 仅在上述实质性开发任务中自动启用。只读排障和代码审查适用。阅读大量源码、调用工具或使用其他技能本身不构成启用理由。
- 仅学习、分析或讨论时直接回答或使用对应技能。仅改文案、拼写、格式或局部样式且不改变行为时跳过。未启用时不加载后续参考、不启动子流程、不附加流程说明。
- 从讨论转入开发时，从该步启用。开发中的临时提问直接回答，恢复同一任务时沿用已选流程。

例如，“追踪登录流程，帮我理解身份校验”属于学习。“排查登录失败的原因”属于故障排查。“比较两种认证方案”属于讨论。“为选定方案制定迁移计划”属于开发。

## 选择技能

本入口只能从以下白名单中选择 Superpowers 子技能。未列出的技能（如 `understanding-codebase`）独立使用，不由本入口调度。新增同级目录不会自动扩展白名单。

- 设计与计划：`brainstorming`、`writing-plans`
- 开发与执行：`executing-plans`、`test-driven-development`、`systematic-debugging`
- 审查与验证：`requesting-code-review`、`receiving-code-review`、`verification-before-completion`、`finishing-a-development-branch`
- 协作与工作区：`dispatching-parallel-agents`、`subagent-driven-development`、`using-git-worktrees`
- 技能维护：`writing-skills`、`diagnosing-superpowers`

先核对技能名是否在白名单内，再按需读取 `../<技能名>/SKILL.md` 并说明用途。优先选择决定工作方式的流程技能，再按需选择实现技能。列入白名单的技能仍须满足项目规则和用户授权条件。

- 设计新功能时，先使用 `brainstorming`。
- 排查故障时，先使用 `systematic-debugging`。

## 架构判断

开发任务开始时，按[架构治理](references/architecture.md)中的“开发前分析”和“变更权限”判断实际影响，并读取适用的项目约束。局部任务轻量自检，结构变更核对调用方并自审，未授权的架构变更先提出方案。即使没有完整计划，遇到新依赖、状态共享或边界变化时也要重新分级，完成前对照实际差异复核。纯问答不加载这份参考。

## 平台适配

如果你使用的运行框架出现在下面，请阅读对应的参考文件以获取特殊说明：

- Claude Code：`references/claude-code-tools.md`
- Codex：`references/codex-tools.md`
- Gemini CLI：`references/gemini-tools.md`
- Pi：`references/pi-tools.md`
- Antigravity：`references/antigravity-tools.md`
- Hermes Agent：`references/hermes-tools.md`
- Muse：`references/muse-tools.md`

## 用户指令

用户的直接请求和项目规则（如 AGENTS.md）优先于技能指令。
