---
name: requesting-code-review
description: 在完成任务、实现主要功能或合并之前使用，用于验证工作是否符合要求
---

# 请求代码审查

派发代码审查者子代理，在问题扩散之前捕获它们。审查者获得精确构建的评估上下文，绝不会获得你的会话历史。

**核心原则：尽早审查，经常审查。**

## 何时请求审查

**必须：**

- 在子代理驱动开发的每个任务之后
- 完成主要功能之后
- 合并到 main 之前

**可选但有价值：**

- 遇到困难时（获得全新视角）
- 重构之前（基线检查）
- 修复复杂 bug 之后

## 如何请求

按[架构治理](../using-superpowers/references/architecture.md)的“开发后自审”界定审查范围。传递项目约束、已批准的边界调整与验证证据。基线应覆盖整个任务，跨提交时用任务开始前的 SHA，未提交的工作另附差异和新增文件。项目要求内联审查时，使用同一模板自行复核并注明审查方式。

**1. 获取 git SHA：**

```bash
BASE_SHA=$(git rev-parse HEAD~1)  # 或：git merge-base origin/main HEAD
HEAD_SHA=$(git rev-parse HEAD)
```

**2. 派发代码审查者子代理：**

派发一个 `general-purpose` 子代理，并填充 [code-reviewer.md](code-reviewer.md) 中的模板。

**占位符：**

- `{DESCRIPTION}`，构建内容的简要总结
- `{PLAN_OR_REQUIREMENTS}`，它应该做什么
- `{BASE_SHA}`，起始提交
- `{HEAD_SHA}`，结束提交

**3. 根据反馈行动：**

- 立即修复 Critical 问题
- 在继续之前修复 Important 问题
- 记录 Minor 问题，稍后处理
- 如果审查者错了，用理由反驳

## 示例

```
[刚完成任务 2：添加验证函数]

你：继续之前，我先请求代码审查。

BASE_SHA=$(git log --oneline | grep "Task 1" | head -1 | cut -d' ' -f1)
HEAD_SHA=$(git rev-parse HEAD)

[派发代码审查者子代理]
  DESCRIPTION: 添加 verifyIndex() 和 repairIndex()，支持 4 种问题类型
  PLAN_OR_REQUIREMENTS: docs/superpowers/plans/deployment-plan.md 中的任务 2
  BASE_SHA: a7981ec
  HEAD_SHA: 3df7661

[子代理返回]：
  优点：架构清晰，有真实测试
  问题：
    Important: 缺少进度指示器
    Minor: 报告间隔使用魔数（100）
  评估：可以继续

你：[修复进度指示器]
[继续任务 3]
```

## 常见借口

| 借口                                     | 现实                                                                                                                          |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| “我自己审查 diff，不派发审查者”          | 你是协调者，内联审查 diff 会消耗推进工作所需的上下文窗口。派发审查者子代理：diff 和评估留在它的上下文中，只有发现会返回给你。 |
| “审查者需要我的完整会话历史才能理解变更” | 给它精确构建的上下文，绝不提供会话历史。这样审查者关注工作成果，而不是你的思考过程。                                          |

## 危险信号

**绝不：**

- 因为“很简单”而跳过审查
- 忽略 Critical 问题
- 在 Important 问题未修复时继续
- 与有效的技术反馈争论

**如果审查者错了：**

- 用技术理由反驳
- 展示证明其有效的代码或测试
- 请求澄清

模板见：[code-reviewer.md](code-reviewer.md)
