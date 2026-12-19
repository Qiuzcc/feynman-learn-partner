# 编写易于发现的 SKILL.md

属于 superpowers:writing-skills：SKILL.md 模板，以及如何命名、描述和控制技能大小，让代理能找到并阅读它。

## SKILL.md 结构

**前置元数据（YAML）：**

- 两个必需字段：`name` 和 `description`（所有支持字段见 [agentskills.io/specification](https://agentskills.io/specification)）
- 总计最多 1024 个字符
- `name`：只使用字母、数字和连字符（不使用括号、特殊字符）
- `description`：第三人称，只描述何时使用（不是做什么）
  - 以“Use when...”开头，聚焦触发条件
  - 包含具体症状、情况和上下文
  - **绝不总结技能流程或工作流**（原因见下文“技能发现优化”）
  - 尽可能少于 500 个字符

```markdown
---
name: Skill-Name-With-Hyphens
description: Use when [具体触发条件和症状]
---

# 技能名称

## 概述

这是什么？用 1-2 句话说明核心原则。

## 何时使用

[只有在决策不明显时才使用小型内联流程图]

包含症状和用例的项目符号列表
何时不要使用

## 核心模式（适用于技术 / 模式）

前后代码对比

## 快速参考

用于快速浏览常见操作的表格或项目符号

## 实现

简单模式内联代码
重型参考或可复用工具链接到文件

## 常见错误

哪里会出错，以及如何修复

## 实际影响（可选）

具体结果
```

## 技能发现优化（SDO）

**对发现至关重要：** 未来代理需要找到你的技能

### 1. 丰富的描述字段

**目的：** 代理阅读描述，决定为给定任务加载哪些技能。让它回答：“我现在应该阅读这个技能吗？”

**格式：** 以“Use when...”开头，聚焦触发条件

**关键：描述 = 何时使用，而不是技能做什么**

描述只应描述触发条件。不要在描述中总结技能流程或工作流。

**为什么重要：** 测试发现，当描述总结工作流时，代理可能遵循描述，而不是阅读完整技能内容。一个描述为“任务之间进行代码审查”的技能，导致代理只做了一次审查，尽管技能流程图清楚显示两次审查（先规格符合性，再代码质量）。

当描述改为仅“Use when executing implementation plans with independent tasks”（没有工作流摘要）后，代理正确阅读了流程图，并遵循两阶段审查流程。

**陷阱：** 总结工作流的描述会创造代理走捷径的入口。技能正文变成代理跳过的文档。

```yaml
# ❌ 不好：总结工作流，代理可能遵循它而不阅读技能
description: Use when executing plans - dispatches subagent per task with code review between tasks

# ❌ 不好：流程细节过多
description: Use for TDD - write test first, watch it fail, write minimal code, refactor

# ✅ 好：只写触发条件，不总结工作流
description: Use when executing implementation plans with independent tasks in the current session

# ✅ 好：只写触发条件
description: Use when implementing any feature or bugfix, before writing implementation code
```

**内容：**

- 使用具体触发条件、症状和情况，表明技能适用
- 描述 _问题_（竞态条件、行为不一致），而不是 _语言特定症状_（setTimeout、sleep）
- 除非技能本身与特定技术相关，否则保持触发条件与技术无关
- 如果技能与特定技术相关，在触发条件中明确说明
- 使用第三人称（注入系统提示词）
- **绝不总结技能流程或工作流**

```yaml
# ❌ 不好：过于抽象、含糊，没有说明何时使用
description: For async testing

# ❌ 不好：第一人称
description: I can help you with async tests when they're flaky

# ❌ 不好：提到技术，但技能并非针对该技术
description: Use when tests use setTimeout/sleep and are flaky

# ✅ 好：以“Use when”开头，描述问题，不写工作流
description: Use when tests have race conditions, timing dependencies, or pass/fail inconsistently

# ✅ 好：技术特定技能，明确触发条件
description: Use when using React Router and handling authentication redirects
```

### 2. 关键词覆盖

使用代理会搜索的词：

- 错误消息：“Hook timed out”“ENOTEMPTY”“race condition”
- 症状：“flaky”“hanging”“zombie”“pollution”
- 同义词：“timeout/hang/freeze”“cleanup/teardown/afterEach”
- 工具：实际命令、库名称、文件类型

### 3. 描述性命名

**使用主动语态，动词优先：**

- ✅ `creating-skills`，而不是 `skill-creation`
- ✅ `condition-based-waiting`，而不是 `async-test-helpers`

### 4. Token 效率（关键）

**问题：** 入门和频繁参考的技能会加载到每次对话中。每个 token 都重要。

**目标词数：**

- 入门工作流：每个少于 150 词
- 频繁加载的技能：总计少于 200 词
- 其他技能：少于 500 词（仍要简洁）

**技巧：**

**将细节移到工具帮助：**

```bash
# ❌ 不好：在 SKILL.md 中记录所有参数
search-conversations supports --text, --both, --after DATE, --before DATE, --limit N

# ✅ 好：引用 --help
search-conversations supports multiple modes and filters. Run --help for details.
```

**使用交叉引用：**

```markdown
# ❌ 不好：重复工作流细节

When searching, dispatch subagent with template...
[重复 20 行指令]

# ✅ 好：引用其他技能

Always use subagents (50-100x context savings). REQUIRED: Use [other-skill-name] for workflow.
```

**压缩示例：**

```markdown
# ❌ 不好：冗长示例（42 词）

用户：“我们以前如何处理 React Router 认证错误？”
你：我会搜索过去的对话，查找 React Router 认证模式。
[派发子代理，搜索查询：“React Router authentication error handling 401”]

# ✅ 好：最小示例（20 词）

用户：“我们以前如何处理 React Router 认证错误？”
你：搜索中……
[派发子代理 → 综合]
```

**消除冗余：**

- 不要重复交叉引用技能中的内容
- 不要解释命令显而易见的内容
- 不要包含同一模式的多个示例

**验证：**

```bash
wc -w skills/path/SKILL.md
# 入门工作流：目标每个少于 150
# 其他频繁加载：目标总计少于 200
```

**按你做什么或核心洞察命名：**

- ✅ `condition-based-waiting` 优于 `async-test-helpers`
- ✅ `using-skills`，而不是 `skill-usage`
- ✅ `flatten-with-flags` 优于 `data-structure-refactoring`
- ✅ `root-cause-tracing` 优于 `debugging-techniques`

**动名词（-ing）适合流程：**

- `creating-skills`、`testing-skills`、`debugging-with-logs`
- 主动，描述你正在做的行动

### 5. 交叉引用其他技能

**编写引用其他技能的文档时：**

只使用技能名称，并添加明确要求标记：

- ✅ 好：`**REQUIRED SUB-SKILL:** Use superpowers:test-driven-development`
- ✅ 好：`**REQUIRED BACKGROUND:** You MUST understand superpowers:systematic-debugging`
- ❌ 不好：`See skills/testing/test-driven-development`（不清楚是否必需）
- ❌ 不好：`@skills/testing/test-driven-development/SKILL.md`（强制加载，消耗上下文）

**为什么不使用 @ 链接：** `@` 语法会立即强制加载文件，在需要之前消耗 200k 以上上下文。
