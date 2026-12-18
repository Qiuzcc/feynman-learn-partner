---
name: using-superpowers
description: 仅在用户显式调用 $using-superpowers 或明确要求使用 Superpowers 流程时，为当前任务选择并调用相关技能。
---

## 启用范围

仅对用户明确指定的任务生效，包括该任务的后续步骤。讨论或修改技能配置不算调用。任务结束后恢复默认行为。

## 选择技能

根据任务需要读取同级目录下对应的 `../<技能名>/SKILL.md`，并说明使用该技能的目的。优先选择决定工作方式的流程技能，再按需选择实现技能。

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
