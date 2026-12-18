---
name: using-superpowers
description: 用户要求修改代码、执行开发任务（如实现功能、排查故障、编写测试、代码审查）或明确要求使用 Superpowers 时启用。简单问答、概念解释和纯讨论不自动启用。
---

## 启用范围

按用户要求完成的工作判断是否启用。每个新任务独立判断。

- 用户明确要求使用 Superpowers 或调用 `$using-superpowers` 时启用。用户明确要求跳过时遵从。单独点名子技能（如 `$brainstorming`）时只启用该技能。
- 修改代码或执行开发任务时自动启用，包括制定实现计划、重构、调试、测试和审查。即使任务无需写入文件，也按实际开发意图判断。
- 简单问答、解释已有代码、比较方案或讨论技能本身时不自动启用。对话转入开发时，从该步开始启用。开发中的临时提问直接回答，继续执行原任务时沿用已选流程。

例如，“为什么这里会循环依赖？”只需解释。“检查项目中的循环依赖并修复”会触发开发流程。

## 选择技能

按需读取同级目录下对应的 `../<技能名>/SKILL.md`，并说明使用该技能的目的。由本入口选择相关子技能，无需用户逐个点名。优先选择决定工作方式的流程技能，再按需选择实现技能。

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
