# 最终审查与收尾

属于 superpowers:subagent-driven-development。计划中的每个任务都已完成。

最终整分支审查也需要审查包：从正在执行的工作树中，按绝对路径运行 `bash scripts/review-package PLAN_FILE MERGE_BASE HEAD`（MERGE_BASE 是分支起点提交，例如 `git merge-base main HEAD`），并把打印的路径包含在最终审查派发中，让最终审查者阅读一个文件，而不是用 git 命令重新推导分支 diff。在可用的最强模型上派发（见 SKILL.md 的模型选择），使用 superpowers:requesting-code-review 的 [code-reviewer.md](../../requesting-code-review/code-reviewer.md)。让它查看账本中的延迟 Minor 和搁置行，以便分诊哪些必须在合并前修复。

如果最终整分支审查返回发现，派发 **一个** 修复子代理，并附上完整发现列表，不要每个发现一个修复者。每个发现一个修复者会重复构建上下文并重跑套件；真实会话中，最终审查修复浪潮的成本超过所有任务总和。然后对修复范围恰好进行一次范围受限重新审查（从正在执行的工作树中，按绝对路径运行 `bash scripts/review-package PLAN_FILE FIX_BASE HEAD`，使用 [re-review-prompt.md](../re-review-prompt.md)）。像修复循环熔断器（references/fix-loop.md）一样裁决剩余发现：带裁决搁置，或对承重发现做出决定并记账。只有停止运行计划的四种情况（SKILL.md 开头）能在这里阻止你。没有第二轮修复浪潮，剩余承重发现会在 finishing-a-development-branch 提供选项时传达给用户。

### 收尾

删除任何内容之前，把账本中每一条包含 `Ruling:` 的行，包括预检裁决、搁置发现、熔断器裁决，全部按做出顺序收集到最终消息的“Rulings I made”下，并附上如果错了的代价。清单必须完整：账本中有一条裁决，清单就必须有一条。这份清单是你就用户利益做出的决定唯一传达给他们的渠道，他们会阅读并重做你弄错的部分。随工作区一起消失的裁决，就是暗中做出的决定。

最终整分支审查干净且修复已合并后，删除此计划的工作区（`rm -rf <workspace>`），git 历史现在就是记录。同级目录属于其他计划，不要动它们。

使用 superpowers:finishing-a-development-branch。
