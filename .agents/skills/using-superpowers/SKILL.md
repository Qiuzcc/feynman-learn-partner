---
name: using-superpowers
description: 在任何对话开始时使用，用于建立查找和调用技能的方式，要求在任何回应之前先调用技能，包括澄清问题
---

<SUBAGENT-STOP>
如果你是被派发来执行特定任务的子代理，请忽略此技能。
</SUBAGENT-STOP>

<EXTREMELY-IMPORTANT>
只要你认为某个技能有哪怕 1% 的可能适用于你正在做的事情，你就绝对必须调用该技能。

如果某个技能适用于你的任务，你就没有选择，必须使用它。

这一点没有商量余地。你不能为自己找借口绕过它。
</EXTREMELY-IMPORTANT>

## 规则

**在任何回应或行动之前调用相关或被明确要求的技能**，包括澄清问题、探索代码库或检查文件。如果后来发现该技能不适用于当前情况，你可以不再使用它。

**进入计划模式之前：** 如果你还没有进行头脑风暴，请先调用 brainstorming 技能。

然后宣布“正在使用 [技能] 来 [目的]”，并严格遵循该技能。如果它包含检查清单，请为每一项创建待办事项。

## 技能优先级

当多个技能同时适用时，流程技能优先，因为它们决定工作方式；随后再由实现技能（如 frontend-design 等）执行具体工作。Brainstorming 和 systematic-debugging 是 Superpowers 中最常见的流程技能，但这一规则适用于所有技能。

- “我们来构建 X” → 先使用 superpowers:brainstorming，再使用实现技能。
- “修复这个 bug” → 先使用 superpowers:systematic-debugging，再使用领域技能。

## 危险信号

出现以下想法意味着停下来，你正在为自己找借口：

| 想法 | 现实 |
|---------|---------|
| “这只是一个简单问题” | 问题也是任务。先检查是否有适用技能。 |
| “我需要先了解更多背景” | 技能检查先于澄清问题。 |
| “我先探索一下代码库” | 技能会告诉你如何探索。先检查技能。 |
| “我快速看一下 git 或文件” | 文件不包含对话背景。先检查技能。 |
| “我先收集一些信息” | 技能会告诉你如何收集信息。 |
| “这不需要正式技能” | 只要存在适用技能，就必须使用。 |
| “我记得这个技能” | 技能会更新。请阅读当前版本。 |
| “这不算任务” | 行动就是任务。先检查技能。 |
| “这个技能太小题大做了” | 简单事情也会变得复杂。使用它。 |
| “我先做这一件事” | 在做任何事之前先检查技能。 |
| “这样做很有成效” | 缺乏纪律会浪费时间。技能可以防止这一点。 |
| “我明白这个理念” | 理解理念不等于使用技能。调用它。 |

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

用户指令（CLAUDE.md、AGENTS.md、GEMINI.md 等文件以及直接请求）优先于技能，技能优先于默认行为。只有当你的用户明确要求时，才可以跳过技能工作流或指令。
