# 技能编写最佳实践

> 学习如何编写代理能够发现并成功使用的有效技能。

好的技能简洁、结构良好，并通过真实使用进行测试。本指南提供实用的编写决策，帮助你编写代理能够发现并有效使用的技能。

有关技能工作原理的概念背景，请参阅 [Skills 概述](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview)。

## 核心原则

### 简洁是关键

[上下文窗口](https://platform.claude.com/docs/en/build-with-claude/context-windows) 是公共资源。你的技能与代理需要知道的其他所有内容共享上下文窗口，包括：

- 系统提示词
- 对话历史
- 其他技能的元数据
- 你的实际请求

技能中的每个 token 并非都有即时成本。启动时，只预加载所有技能的元数据（名称和描述）。代理只在技能变得相关时阅读 SKILL.md，并且只在需要时阅读其他文件。然而，SKILL.md 中的简洁性仍然重要：一旦代理加载它，每个 token 都会与对话历史和其他上下文竞争。

**默认假设：** 代理已经非常聪明

只添加代理尚不知道的上下文。质疑每条信息：

- “代理真的需要这段解释吗？”
- “我可以假设代理知道这一点吗？”
- “这段文字值得消耗这些 token 吗？”

**好示例：简洁**（约 50 个 token）：

````markdown theme={null}
## 提取 PDF 文本

使用 pdfplumber 提取文本：

```python
import pdfplumber

with pdfplumber.open("file.pdf") as pdf:
    text = pdf.pages[0].extract_text()
```
````

**坏示例：过于冗长**（约 150 个 token）：

```markdown theme={null}
## 提取 PDF 文本

PDF（便携式文档格式）文件是一种常见文件格式，包含文本、图像和其他内容。
要从 PDF 提取文本，你需要使用一个库。PDF 处理库有很多，但我们推荐
pdfplumber，因为它易于使用，并且能很好地处理大多数情况。
首先，你需要用 pip 安装它。然后你可以使用下面的代码……
```

简洁版本假设代理知道 PDF 是什么，以及库如何工作。

### 设置适当的自由度

让具体程度与任务的脆弱性和可变性相匹配。

**高自由度**（基于文字的指令）：

适用于：

- 多种有效方法
- 决策依赖上下文
- 依靠启发式方法

示例：

```markdown theme={null}
## 代码审查流程

1. 分析代码结构和组织
2. 检查潜在 bug 或边界情况
3. 提出可读性和可维护性改进建议
4. 验证是否符合项目约定
```

**中等自由度**（带参数的伪代码或脚本）：

适用于：

- 存在首选模式
- 可以接受一些变化
- 配置会影响行为

示例：

````markdown theme={null}
## 生成报告

使用此模板，并按需自定义：

```python
def generate_report(data, format="markdown", include_charts=True):
    # 处理数据
    # 以指定格式生成输出
    # 可选地包含可视化
```
````

**低自由度**（特定脚本，很少或没有参数）：

适用于：

- 操作脆弱且容易出错
- 一致性至关重要
- 必须遵循特定顺序

示例：

````markdown theme={null}
## 数据库迁移

严格运行此脚本：

```bash
python scripts/migrate.py --verify --backup
```

不要修改命令或添加额外参数。
````

**类比：** 把代理想象成探索路径的机器人：

- **两侧都是悬崖的窄桥：** 只有一条安全前进路线。提供具体护栏和精确指令（低自由度）。例如：必须按精确顺序运行的数据库迁移。
- **没有危险的旷野：** 许多路径都能成功。给出总体方向，信任代理找到最佳路线（高自由度）。例如：代码审查，最佳方法取决于上下文。

### 用你计划使用的所有模型测试

技能是对模型的补充，因此有效性取决于底层模型。用你计划使用的所有模型测试你的技能。

**按模型考虑测试：**

- **Claude Haiku**（快速、经济）：技能是否提供足够指导？
- **Claude Sonnet**（均衡）：技能是否清晰高效？
- **Claude Opus**（强大推理）：技能是否避免过度解释？

对 Opus 完美有效的内容，对 Haiku 可能需要更多细节。如果你计划跨多个模型使用技能，目标是指令对所有模型都有效。

## 技能结构

<Note>
  **YAML 前置元数据：** SKILL.md 前置元数据需要两个字段：

- `name`，技能的人类可读名称（最多 64 个字符）
- `description`，技能做什么以及何时使用的一句话描述（最多 1024 个字符）

完整技能结构细节见 [Skills 概述](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview#skill-structure)。
</Note>

### 命名约定

使用一致的命名模式，让技能更容易被引用和讨论。我们建议技能名称使用**动名词形式**（动词 + -ing），因为它清楚描述技能提供的活动或能力。

**好的命名示例（动名词形式）：**

- “处理 PDF”
- “分析电子表格”
- “管理数据库”
- “测试代码”
- “编写文档”

**可接受的替代方案：**

- 名词短语：“PDF 处理”“电子表格分析”
- 行动导向：“处理 PDF”“分析电子表格”

**避免：**

- 含糊名称：“助手”“工具”“实用程序”
- 过于通用：“文档”“数据”“文件”
- 技能集合内部模式不一致

一致命名有助于：

- 在文档和对话中引用技能
- 一眼理解技能用途
- 组织和搜索多个技能
- 维护专业、统一的技能库

### 编写有效描述

`description` 字段支持技能发现，应同时包含技能做什么和何时使用。

<Warning>
  **始终使用第三人称。** 描述会注入系统提示词，视角不一致可能导致发现问题。

- **好：**“处理 Excel 文件并生成报告”
- **避免：**“我可以帮你处理 Excel 文件”
- **避免：**“你可以用这个处理 Excel 文件”
</Warning>

**具体并包含关键词。** 同时包含技能做什么，以及何时使用的具体触发条件或上下文。

每个技能恰好有一个描述字段。描述对技能选择至关重要：代理用它从可能超过 100 个可用技能中选择正确技能。你的描述必须提供足够细节，让代理知道何时选择此技能，而 SKILL.md 的其余部分提供实现细节。

有效示例：

**PDF 处理技能：**

```yaml theme={null}
description: 从 PDF 文件提取文本和表格、填写表单、合并文档。在处理 PDF 文件，或用户提到 PDF、表单或文档提取时使用。
```

**Excel 分析技能：**

```yaml theme={null}
description: 分析 Excel 电子表格、创建数据透视表、生成图表。在分析 Excel 文件、电子表格、表格数据或 .xlsx 文件时使用。
```

**Git 提交助手技能：**

```yaml theme={null}
description: 通过分析 git diff 生成描述性提交消息。在用户请求帮助编写提交消息或审查已暂存变更时使用。
```

避免以下含糊描述：

```yaml theme={null}
description: 帮助处理文档
```

```yaml theme={null}
description: 处理数据
```

```yaml theme={null}
description: 处理文件相关事情
```

### 渐进披露模式

SKILL.md 充当概述，像入门指南的目录一样，按需将代理指向详细材料。有关渐进披露工作原理的解释，见概述中的 [Skills 如何工作](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview#how-skills-work)。

**实用指导：**

- 为获得最佳性能，将 SKILL.md 正文控制在 500 行以内
- 接近此限制时，将内容拆分为独立文件
- 使用以下模式有效组织指令、代码和资源

#### 可视化概述：从简单到复杂

基本技能只包含一个 SKILL.md 文件，其中含元数据和指令：

<img src="https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-simple-file.png?fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=87782ff239b297d9a9e8e1b72ed72db9" alt="简单 SKILL.md 文件，显示 YAML 前置元数据和 Markdown 正文" data-og-width="2048" width="2048" data-og-height="1153" height="1153" data-path="images/agent-skills-simple-file.png" data-optimize="true" data-opv="3" srcset="https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-simple-file.png?w=280&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=c61cc33b6f5855809907f7fda94cd80e 280w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-simple-file.png?w=560&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=90d2c0c1c76b36e8d485f49e0810dbfd 560w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-simple-file.png?w=840&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=ad17d231ac7b0bea7e5b4d58fb4aeabb 840w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-simple-file.png?w=1100&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=f5d0a7a3c668435bb0aee9a3a8f8c329 1100w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-simple-file.png?w=1650&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=0e927c1af9de5799cfe557d12249f6e6 1650w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-simple-file.png?w=2500&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=46bbb1a51dd4c8202a470ac8c80a893d 2500w" />

随着技能增长，你可以打包额外内容，让代理只在需要时加载：

<img src="https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-bundling-content.png?fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=a5e0aa41e3d53985a7e3e43668a33ea3" alt="打包 reference.md 和 forms.md 等额外参考文件" data-og-width="2048" width="2048" data-og-height="1327" height="1327" data-path="images/agent-skills-bundling-content.png" data-optimize="true" data-opv="3" srcset="https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-bundling-content.png?w=280&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=f8a0e73783e99b4a643d79eac86b70a2 280w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-bundling-content.png?w=560&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=dc510a2a9d3f14359416b706f067904a 560w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-bundling-content.png?w=840&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=82cd6286c966303f7dd914c28170e385 840w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-bundling-content.png?w=1100&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=56f3be36c77e4fe4b523df209a6824c6 1100w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-bundling-content.png?w=1650&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=d22b5161b2075656417d56f41a74f3dd 1650w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-bundling-content.png?w=2500&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=3dd4bdd6850ffcc96c6c45fcb0acd6eb 2500w" />

完整技能目录结构可能如下：

```
pdf/
├── SKILL.md              # 主指令（触发时加载）
├── FORMS.md              # 表单填写指南（按需加载）
├── reference.md          # API 参考（按需加载）
├── examples.md           # 使用示例（按需加载）
└── scripts/
    ├── analyze_form.py   # 实用脚本（执行，不加载）
    ├── fill_form.py      # 表单填写脚本
    └── validate.py       # 验证脚本
```

#### 模式 1：带参考的高层指南

````markdown theme={null}
---
name: PDF Processing
description: 从 PDF 文件提取文本和表格、填写表单、合并文档。在处理 PDF 文件，或用户提到 PDF、表单或文档提取时使用。
---

# PDF 处理

## 快速开始

使用 pdfplumber 提取文本：

```python
import pdfplumber
with pdfplumber.open("file.pdf") as pdf:
    text = pdf.pages[0].extract_text()
```

## 高级功能

**表单填写：** 完整指南见 [FORMS.md](FORMS.md)
**API 参考：** 所有方法见 [REFERENCE.md](REFERENCE.md)
**示例：** 常见模式见 [EXAMPLES.md](EXAMPLES.md)
````

代理只在需要时加载 FORMS.md、REFERENCE.md 或 EXAMPLES.md。

#### 模式 2：按领域组织

对于涵盖多个领域的技能，按领域组织内容，避免加载无关上下文。当用户询问销售指标时，代理只需阅读销售相关 schema，而不需要财务或营销数据。这样可降低 token 使用量并保持上下文聚焦。

```
bigquery-skill/
├── SKILL.md（概述和导航）
└── reference/
    ├── finance.md（收入、账单指标）
    ├── sales.md（机会、管道）
    ├── product.md（API 使用、功能）
    └── marketing.md（活动、归因）
```

````markdown SKILL.md theme={null}
# BigQuery 数据分析

## 可用数据集

**财务：** 收入、ARR、账单 → 见 [reference/finance.md](reference/finance.md)
**销售：** 机会、管道、账户 → 见 [reference/sales.md](reference/sales.md)
**产品：** API 使用、功能、采用 → 见 [reference/product.md](reference/product.md)
**营销：** 活动、归因、邮件 → 见 [reference/marketing.md](reference/marketing.md)

## 快速搜索

使用 grep 查找特定指标：

```bash
grep -i "revenue" reference/finance.md
grep -i "pipeline" reference/sales.md
grep -i "api usage" reference/product.md
```
````

#### 模式 3：条件细节

展示基础内容，链接到高级内容：

```markdown theme={null}
# DOCX 处理

## 创建文档

新文档使用 docx-js。见 [DOCX-JS.md](DOCX-JS.md)。

## 编辑文档

对于简单编辑，直接修改 XML。

**对于修订：** 见 [REDLINING.md](REDLINING.md)
**对于 OOXML 细节：** 见 [OOXML.md](OOXML.md)
```

代理只在用户需要这些功能时阅读 REDLINING.md 或 OOXML.md。

### 避免深层嵌套引用

当文件从其他被引用文件中被引用时，代理可能只部分阅读文件。遇到嵌套引用时，代理可能使用 `head -100` 等命令预览内容，而不是阅读完整文件，导致信息不完整。

**引用与 SKILL.md 保持一层深度。** 所有参考文件都应直接从 SKILL.md 链接，确保代理在需要时阅读完整文件。

**坏示例：层级太深：**

```markdown theme={null}
# SKILL.md

见 [advanced.md](advanced.md)……

# advanced.md

见 [details.md](details.md)……

# details.md

实际信息在这里……
```

**好示例：一层深度：**

```markdown theme={null}
# SKILL.md

**基本用法：** [SKILL.md 中的指令]
**高级功能：** 见 [advanced.md](advanced.md)
**API 参考：** 见 [reference.md](reference.md)
**示例：** 见 [examples.md](examples.md)
```

### 为较长参考文件添加目录

对于超过 100 行的参考文件，在顶部添加目录。这样即使代理只预览部分内容，也能看到可用信息的完整范围。

**示例：**

```markdown theme={null}
# API 参考

## 目录

- 认证和设置
- 核心方法（创建、读取、更新、删除）
- 高级功能（批量操作、webhooks）
- 错误处理模式
- 代码示例

## 认证和设置

……
```

然后代理可以阅读完整文件，或按需跳到特定章节。

有关这种基于文件系统的架构如何实现渐进披露的细节，见下文“高级”部分的 [运行时环境](#运行时环境)。

## 工作流和反馈循环

### 将工作流用于复杂任务

把复杂操作拆分为清晰的顺序步骤。对于特别复杂的工作流，提供代理可以复制到回应中并逐项勾选的检查清单。

**示例 1：研究综合工作流**（适用于无代码技能）：

````markdown theme={null}
## 研究综合工作流

复制此检查清单并跟踪进度：

```
研究进度：
- [ ] 步骤 1：阅读所有来源文档
- [ ] 步骤 2：识别关键主题
- [ ] 步骤 3：交叉核对声明
- [ ] 步骤 4：创建结构化摘要
- [ ] 步骤 5：验证引用
```

**步骤 1：阅读所有来源文档**

审查 `sources/` 目录中的每份文档。记录主要论点和支持证据。

**步骤 2：识别关键主题**

寻找跨来源的模式。哪些主题反复出现？来源在哪里一致或分歧？

**步骤 3：交叉核对声明**

对每项主要声明，验证它出现在来源材料中。记录每个要点由哪个来源支持。

**步骤 4：创建结构化摘要**

按主题组织发现。包括：

- 主要声明
- 来源中的支持证据
- 冲突观点（如果有）

**步骤 5：验证引用**

检查每个声明是否引用正确的来源文档。如果引用不完整，返回步骤 3。
````

此示例说明工作流如何应用于不需要代码的分析任务。检查清单模式适用于任何复杂的多步骤流程。

**示例 2：PDF 表单填写工作流**（适用于有代码技能）：

````markdown theme={null}
## PDF 表单填写工作流

复制此检查清单，完成后逐项勾选：

```
任务进度：
- [ ] 步骤 1：分析表单（运行 analyze_form.py）
- [ ] 步骤 2：创建字段映射（编辑 fields.json）
- [ ] 步骤 3：验证映射（运行 validate_fields.py）
- [ ] 步骤 4：填写表单（运行 fill_form.py）
- [ ] 步骤 5：验证输出（运行 verify_output.py）
```

**步骤 1：分析表单**

运行：`python scripts/analyze_form.py input.pdf`

这会提取表单字段及其位置，并保存到 `fields.json`。

**步骤 2：创建字段映射**

编辑 `fields.json`，为每个字段添加值。

**步骤 3：验证映射**

运行：`python scripts/validate_fields.py fields.json`

继续之前修复任何验证错误。

**步骤 4：填写表单**

运行：`python scripts/fill_form.py input.pdf fields.json output.pdf`

**步骤 5：验证输出**

运行：`python scripts/verify_output.py output.pdf`

如果验证失败，返回步骤 2。
````

清晰步骤可以防止代理跳过关键验证。检查清单帮助你和代理跟踪多步骤工作流进度。

### 实现反馈循环

**常见模式：** 运行验证器 → 修复错误 → 重复

此模式显著提高输出质量。

**示例 1：风格指南符合性**（适用于无代码技能）：

```markdown theme={null}
## 内容审查流程

1. 按照 STYLE_GUIDE.md 中的指南起草内容
2. 对照检查清单审查：
   - 检查术语一致性
   - 验证示例符合标准格式
   - 确认所有必需章节都存在
3. 如果发现问题：
   - 记录每个问题及具体章节引用
   - 修改内容
   - 再次审查检查清单
4. 只有满足所有要求后才继续
5. 完成并保存文档
```

此示例使用参考文档而不是脚本展示验证循环。“验证器”是 STYLE\_GUIDE.md，代理通过阅读和比较执行检查。

**示例 2：文档编辑流程**（适用于有代码技能）：

```markdown theme={null}
## 文档编辑流程

1. 编辑 `word/document.xml`
2. **立即验证：** `python ooxml/scripts/validate.py unpacked_dir/`
3. 如果验证失败：
   - 仔细阅读错误消息
   - 修复 XML 中的问题
   - 再次运行验证
4. **只有验证通过后才继续**
5. 重新打包：`python ooxml/scripts/pack.py unpacked_dir/ output.docx`
6. 测试输出文档
```

验证循环可以及早捕获错误。

## 内容指南

### 避免时间敏感信息

不要包含会过时的信息：

**坏示例：时间敏感**（会变错）：

```markdown theme={null}
如果你在 2025 年 8 月之前做这件事，使用旧 API。
2025 年 8 月之后，使用新 API。
```

**好示例**（使用“旧模式”章节）：

```markdown theme={null}
## 当前方法

使用 v2 API 端点：`api.example.com/v2/messages`

## 旧模式

<details>
<summary>旧版 v1 API（2025-08 弃用）</summary>

v1 API 使用：`api.example.com/v1/messages`

此端点已不再支持。
</details>
```

旧模式章节提供历史背景，又不弄乱主要内容。

### 使用一致术语

选择一个术语，并在整个技能中使用：

**好，一致：**

- 始终使用“API 端点”
- 始终使用“字段”
- 始终使用“提取”

**坏，不一致：**

- 混用“API 端点”“URL”“API 路由”“路径”
- 混用“字段”“框”“元素”“控件”
- 混用“提取”“拉取”“获取”“检索”

一致性有助于代理理解和遵循指令。

## 常见模式

### 模板模式

为输出格式提供模板。让严格程度符合你的需求。

**对于严格要求**（如 API 响应或数据格式）：

````markdown theme={null}
## 报告结构

始终使用此精确模板结构：

```markdown
# [分析标题]

## 执行摘要

[关键发现的一段概述]

## 关键发现

- 发现 1 及支持数据
- 发现 2 及支持数据
- 发现 3 及支持数据

## 建议

1. 具体可执行建议
2. 具体可执行建议
```
````

**对于灵活指导**（需要改编时）：

````markdown theme={null}
## 报告结构

以下是一个合理的默认格式，但请根据分析做出最佳判断：

```markdown
# [分析标题]

## 执行摘要

[概述]

## 关键发现

[根据发现调整章节]

## 建议

[针对具体上下文定制]
```

根据具体分析类型，按需调整章节。
````

### 示例模式

对于输出质量依赖示例的技能，像常规提示一样提供输入 / 输出对：

````markdown theme={null}
## 提交消息格式

按照以下示例生成提交消息：

**示例 1：**
输入：添加基于 JWT 令牌的用户认证
输出：

```
feat(auth): implement JWT-based authentication

Add login endpoint and token validation middleware
```

**示例 2：**
输入：修复报告中日期显示错误的 bug
输出：

```
fix(reports): correct date formatting in timezone conversion

Use UTC timestamps consistently across report generation
```

**示例 3：**
输入：更新依赖并重构错误处理
输出：

```
chore: update dependencies and refactor error handling

- Upgrade lodash to 4.17.21
- Standardize error response format across endpoints
```

遵循此风格：type(scope): 简要描述，然后详细说明。
````

示例比单独描述更能帮助代理理解所需风格和细节程度。

### 条件工作流模式

引导代理完成决策点：

```markdown theme={null}
## 文档修改工作流

1. 确定修改类型：

   **创建新内容？** → 遵循下方“创建工作流”
   **编辑现有内容？** → 遵循下方“编辑工作流”

2. 创建工作流：
   - 使用 docx-js 库
   - 从头构建文档
   - 导出为 .docx 格式

3. 编辑工作流：
   - 解包现有文档
   - 直接修改 XML
   - 每次变更后验证
   - 完成后重新打包
```

<Tip>
  如果工作流步骤很多、变得庞大或复杂，考虑将它们移到独立文件，并告诉代理根据当前任务阅读相应文件。
</Tip>

## 评估与迭代

### 先构建评估

**在编写大量文档之前创建评估。** 这确保技能解决真实问题，而不是记录想象出来的问题。

**评估驱动开发：**

1. **识别缺口：** 没有技能时，让代理运行代表性任务。记录具体失败或缺失上下文
2. **创建评估：** 构建三个测试这些缺口的场景
3. **建立基线：** 测量没有技能时代理的表现
4. **编写最小指令：** 创建足够解决缺口并通过评估的最少内容
5. **迭代：** 执行评估，与基线比较，并改进

这种方法确保你解决实际问题，而不是预测可能永远不会出现的需求。

**评估结构：**

```json theme={null}
{
  "skills": ["pdf-processing"],
  "query": "从该 PDF 文件提取所有文本并保存到 output.txt",
  "files": ["test-files/document.pdf"],
  "expected_behavior": [
    "使用合适的 PDF 处理库或命令行工具成功读取 PDF 文件",
    "提取文档所有页面的文本内容，不遗漏任何页面",
    "以清晰、可读的格式将提取文本保存为 output.txt"
  ]
}
```

<Note>
  此示例展示了使用简单测试评分标准的数据驱动评估。我们目前不提供运行这些评估的内置方式。用户可以创建自己的评估系统。评估是你衡量技能有效性的真相来源。
</Note>

### 与代理一起迭代开发技能

最有效的技能开发过程涉及代理本身。与一个实例（“代理 A”）合作，创建供其他实例（“代理 B”）使用的技能。代理 A 帮助你设计和改进指令，代理 B 在真实任务中测试它们。这种方法有效，因为底层模型既理解如何编写有效的代理指令，也理解代理需要什么信息。

**创建新技能：**

1. **没有技能时完成任务：** 使用普通提示，与代理 A 一起解决问题。过程中，你自然会提供上下文、解释偏好并分享流程知识。注意你反复提供的信息。

2. **识别可复用模式：** 完成任务后，识别你提供的哪些上下文对未来类似任务有用。

   **示例：** 如果你完成了 BigQuery 分析，你可能提供了表名、字段定义、过滤规则（如“始终排除测试账户”）和常见查询模式。

3. **让代理 A 创建技能：**“创建一个技能，捕获我们刚使用的 BigQuery 分析模式。包括表 schema、命名约定和过滤测试账户的规则。”

   <Tip>
     现代代理原生理解技能格式和结构。你不需要特殊系统提示词或“编写技能”技能来获得创建帮助。只需让代理创建技能，它就会生成结构正确的 SKILL.md 内容，包括合适的前置元数据和正文。
   </Tip>

4. **审查简洁性：** 检查代理 A 是否添加了不必要的解释。询问：“删除关于胜率含义的解释，代理已经知道了。”

5. **改进信息架构：** 让代理 A 更有效地组织内容。例如：“这样组织，让表 schema 位于独立参考文件中。我们以后可能添加更多表。”

6. **在类似任务上测试：** 让代理 B（加载技能的全新实例）在相关用例上使用技能。观察代理 B 是否找到正确信息、正确应用规则并成功完成任务。

7. **根据观察迭代：** 如果代理 B 遇到困难或遗漏内容，带着具体情况返回代理 A：“代理使用此技能时，忘记筛选第四季度日期。我们是否应该添加关于日期过滤模式的章节？”

**迭代现有技能：**

改进技能时，继续使用相同的分层模式。你在以下两者之间交替：

- **与代理 A 合作**（帮助改进技能的专家）
- **与代理 B 测试**（使用技能执行真实工作的代理）
- **观察代理 B 的行为**，并把洞察带回代理 A

1. **在真实工作流中使用技能：** 给代理 B（加载技能）真实任务，而不是测试场景

2. **观察代理 B 的行为：** 记录它在哪些地方遇到困难、成功或做出意外选择

   **示例观察：**“当我让代理 B 生成区域销售报告时，它写了查询，却忘记排除测试账户，尽管技能提到了这条规则。”

3. **返回代理 A 改进：** 分享当前 SKILL.md，并描述观察结果。询问：“我注意到代理 B 在区域报告中忘记筛选测试账户。技能提到了过滤，但也许它不够突出？”

4. **审查代理 A 的建议：** 代理 A 可能建议重新组织，让规则更突出，使用“必须筛选”而非“始终筛选”等更强语言，或重构工作流章节。

5. **应用并测试变更：** 用代理 A 的改进更新技能，然后用代理 B 在类似请求上再次测试

6. **根据使用重复：** 遇到新场景时，继续观察、改进、测试循环。每次迭代都基于真实代理行为，而不是假设来改进技能。

**收集团队反馈：**

1. 与团队成员分享技能并观察使用情况
2. 询问：技能是否在预期时触发？指令是否清晰？缺少什么？
3. 纳入反馈，解决你自己使用模式中的盲点

**为什么这种方法有效：** 代理 A 理解代理需求，你提供领域专业知识，代理 B 通过真实使用揭示缺口，迭代改进基于观察行为，而不是假设。

### 观察代理如何浏览技能

迭代技能时，注意代理实际如何使用它们。关注：

- **意外探索路径：** 代理是否按你未预料的顺序阅读文件？这可能表明结构没有你想象的直观
- **遗漏关联：** 代理是否没有遵循重要文件的引用？链接可能需要更明确或更突出
- **过度依赖某些章节：** 如果代理反复阅读同一文件，考虑该内容是否应放入主 SKILL.md
- **忽略内容：** 如果代理从不访问随附文件，它可能不必要，或主指令没有清楚提示

根据这些观察迭代，而不是假设。技能元数据中的 `name` 和 `description` 尤其关键。代理用它们决定是否针对当前任务触发技能。确保它们清楚描述技能做什么以及何时使用。

## 要避免的反模式

### 避免 Windows 风格路径

即使在 Windows 上，文件路径也始终使用正斜杠：

- ✓ **好：** `scripts/helper.py`、`reference/guide.md`
- ✗ **避免：** `scripts\helper.py`、`reference\guide.md`

Unix 风格路径跨平台有效，而 Windows 风格路径在 Unix 系统上会导致错误。

### 避免提供过多选项

除非必要，不要展示多种方法：

````markdown theme={null}
**坏示例：选项过多**（令人困惑）：
“你可以使用 pypdf、pdfplumber、PyMuPDF、pdf2image，或者……”

**好示例：提供默认值**（带逃生通道）：
“使用 pdfplumber 提取文本：

```python
import pdfplumber
```

对于需要 OCR 的扫描 PDF，改用 pdf2image 和 pytesseract。”
````

## 高级：包含可执行代码的技能

以下章节聚焦于包含可执行脚本的技能。如果你的技能只使用 Markdown 指令，请跳到 [有效技能检查清单](#有效技能检查清单)。

### 解决，而不是甩锅

为技能编写脚本时，处理错误条件，而不是把问题甩给代理。

**好示例：显式处理错误：**

```python theme={null}
def process_file(path):
    """处理文件，如果不存在则创建。"""
    try:
        with open(path) as f:
            return f.read()
    except FileNotFoundError:
        # 创建默认内容文件，而不是失败
        print(f"File {path} not found, creating default")
        with open(path, 'w') as f:
            f.write('')
        return ''
    except PermissionError:
        # 提供替代方案，而不是失败
        print(f"Cannot access {path}, using default")
        return ''
```

**坏示例：甩锅给代理：**

```python theme={null}
def process_file(path):
    # 直接失败，让代理自己想办法
    return open(path).read()
```

配置参数也应有理由并记录，避免“巫术常量”（Ousterhout 定律）。如果你不知道正确值，代理如何确定它？

**好示例：自我说明：**

```python theme={null}
# HTTP 请求通常在 30 秒内完成
# 更长超时用于应对慢速连接
REQUEST_TIMEOUT = 30

# 三次重试在可靠性和速度之间取得平衡
# 大多数间歇性故障在第二次重试前解决
MAX_RETRIES = 3
```

**坏示例：魔数：**

```python theme={null}
TIMEOUT = 47  # 为什么是 47？
RETRIES = 5   # 为什么是 5？
```

### 提供实用脚本

即使代理能够编写脚本，预制脚本也有优势：

**实用脚本的优势：**

- 比生成的代码更可靠
- 节省 token（无需把代码放入上下文）
- 节省时间（无需生成代码）
- 确保多次使用的一致性

<img src="https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-executable-scripts.png?fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=4bbc45f2c2e0bee9f2f0d5da669bad00" alt="将可执行脚本与指令文件一起打包" data-og-width="2048" width="2048" data-og-height="1154" height="1154" data-path="images/agent-skills-executable-scripts.png" data-optimize="true" data-opv="3" srcset="https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-executable-scripts.png?w=280&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=9a04e6535a8467bfeea492e517de389f 280w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-executable-scripts.png?w=560&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=e49333ad90141af17c0d7651cca7216b 560w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-executable-scripts.png?w=840&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=954265a5df52223d6572b6214168c428 840w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-executable-scripts.png?w=1100&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=2ff7a2d8f2a83ee8af132b29f10150fd 1100w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-executable-scripts.png?w=1650&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=48ab96245e04077f4d15e9170e081cfb 1650w, https://mintcdn.com/anthropic-claude-docs/4Bny2bjzuGBK7o00/images/agent-skills-executable-scripts.png?w=2500&fit=max&auto=format&n=4Bny2bjzuGBK7o00&q=85&s=0301a6c8b3ee879497cc5b5483177c90 2500w" />

上图展示了可执行脚本如何与指令文件协同工作。指令文件（forms.md）引用脚本，代理无需将脚本内容加载到上下文即可执行。

**重要区别：** 在指令中明确代理应该：

- **执行脚本**（最常见）：“运行 `analyze_form.py` 提取字段”
- **将其作为参考阅读**（用于复杂逻辑）：“字段提取算法见 `analyze_form.py`”

对于大多数实用脚本，优先执行，因为它更可靠、更高效。脚本执行工作原理见下文 [运行时环境](#运行时环境)。

**示例：**

````markdown theme={null}
## 实用脚本

**analyze_form.py：** 从 PDF 提取所有表单字段

```bash
python scripts/analyze_form.py input.pdf > fields.json
```

输出格式：

```json
{
  "field_name": { "type": "text", "x": 100, "y": 200 },
  "signature": { "type": "sig", "x": 150, "y": 500 }
}
```

**validate_boxes.py：** 检查重叠边界框

```bash
python scripts/validate_boxes.py fields.json
# 返回：“OK”或列出冲突
```

**fill_form.py：** 将字段值应用到 PDF

```bash
python scripts/fill_form.py input.pdf fields.json output.pdf
```
````

### 使用视觉分析

当输入可以渲染为图像时，让代理分析它们：

````markdown theme={null}
## 表单布局分析

1. 将 PDF 转换为图像：

   ```bash
   python scripts/pdf_to_images.py form.pdf
   ```

2. 分析每个页面图像，识别表单字段
3. 代理可以在视觉上看到字段位置和类型
````

<Note>
  在此示例中，你需要编写 `pdf_to_images.py` 脚本。
</Note>

代理视觉能力有助于理解布局和结构。

### 创建可验证的中间输出

当代理执行复杂、开放式任务时，可能犯错。“计划—验证—执行”模式让代理先以结构化格式创建计划，再在执行前用脚本验证计划，从而及早捕获错误。

**示例：** 假设要求代理根据电子表格更新 PDF 中的 50 个表单字段。没有验证，它可能引用不存在的字段、创建冲突值、遗漏必需字段，或错误应用更新。

**解决方案：** 使用上文的工作流模式（PDF 表单填写），但添加一个中间 `changes.json` 文件，在应用变更前验证。工作流变为：分析 → **创建计划文件** → **验证计划** → 执行 → 验证。

**为什么此模式有效：**

- **及早捕获错误：** 验证在应用变更之前发现问题
- **机器可验证：** 脚本提供客观验证
- **规划可逆：** 代理可以迭代计划而不触碰原始文件
- **调试清晰：** 错误消息指出具体问题

**何时使用：** 批量操作、破坏性变更、复杂验证规则、高风险操作。

**实现技巧：** 验证脚本应输出具体错误消息，例如“找不到字段 'signature\_date'。可用字段：customer\_name、order\_total、signature\_date\_signed”，帮助代理修复问题。

### 打包依赖

技能在具有平台特定限制的代码执行环境中运行：

- **claude.ai：** 可以从 npm 和 PyPI 安装包，并从 GitHub 仓库拉取
- **Anthropic API：** 没有网络访问，也没有运行时包安装

在 SKILL.md 中列出必需包，并验证它们在[代码执行工具文档](https://platform.claude.com/docs/en/agents-and-tools/tool-use/code-execution-tool)中可用。

### 运行时环境

技能在具有文件系统访问、bash 命令和代码执行能力的代码执行环境中运行。有关此架构的概念解释，见概述中的 [Skills 架构](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview#the-skills-architecture)。

**这对编写的影响：**

**代理如何访问技能：**

1. **元数据预加载：** 启动时，所有技能 YAML 前置元数据中的名称和描述加载到系统提示词
2. **文件按需读取：** 代理使用文件读取工具，在需要时从文件系统访问 SKILL.md 和其他文件
3. **脚本高效执行：** 实用脚本可以通过 bash 执行，无需将完整内容加载到上下文。只有脚本输出消耗 token
4. **大文件无上下文惩罚：** 参考文件、数据或文档在实际阅读前不消耗上下文 token

- **文件路径很重要：** 代理像浏览文件系统一样浏览技能目录。使用正斜杠（`reference/guide.md`），不要使用反斜杠
- **描述性命名文件：** 使用表明内容的名称，如 `form_validation_rules.md`，而不是 `doc2.md`
- **为发现而组织：** 按领域或功能组织目录
  - 好：`reference/finance.md`、`reference/sales.md`
  - 坏：`docs/file1.md`、`docs/file2.md`
- **打包全面资源：** 包含完整 API 文档、大量示例、大型数据集；访问前不消耗上下文
- **确定性操作优先脚本：** 编写 `validate_form.py`，而不是让代理生成验证代码
- **明确执行意图：**
  - “运行 `analyze_form.py` 提取字段”（执行）
  - “提取算法见 `analyze_form.py`”（作为参考阅读）
- **测试文件访问模式：** 用真实请求验证代理能浏览你的目录结构

**示例：**

```
bigquery-skill/
├── SKILL.md（概述，指向参考文件）
└── reference/
    ├── finance.md（收入指标）
    ├── sales.md（管道数据）
    └── product.md（使用分析）
```

当用户询问收入时，代理阅读 SKILL.md，看到对 `reference/finance.md` 的引用，并调用 bash 只读取该文件。sales.md 和 product.md 仍留在文件系统中，在需要前消耗零上下文 token。正是这种基于文件系统的模型实现了渐进披露。代理可以导航并选择性加载每个任务确切需要的内容。

完整技术架构细节见 Skills 概述中的 [Skills 如何工作](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview#how-skills-work)。

### MCP 工具引用

如果你的技能使用 MCP（模型上下文协议）工具，始终使用完全限定工具名称，避免“找不到工具”错误。

**格式：** `ServerName:tool_name`

**示例：**

```markdown theme={null}
使用 BigQuery:bigquery_schema 工具检索表 schema。
使用 GitHub:create_issue 工具创建 issue。
```

其中：

- `BigQuery` 和 `GitHub` 是 MCP 服务器名称
- `bigquery_schema` 和 `create_issue` 是这些服务器中的工具名称

没有服务器前缀时，代理可能无法定位工具，尤其是在有多个 MCP 服务器时。

### 不要假设工具已安装

不要假设包可用：

`````markdown theme={null}
**坏示例：假设已安装：**
“使用 pdf 库处理文件。”

**好示例：明确依赖：**
“安装必需包：`pip install pypdf`

然后使用：

````python
from pypdf import PdfReader
reader = PdfReader("file.pdf")
```”
````
`````

## 技术说明

### YAML 前置元数据要求

SKILL.md 前置元数据需要 `name`（最多 64 个字符）和 `description`（最多 1024 个字符）字段。完整结构细节见 [Skills 概述](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview#skill-structure)。

### Token 预算

为获得最佳性能，将 SKILL.md 正文控制在 500 行以内。如果内容超过此限制，使用前文渐进披露模式拆分为独立文件。架构细节见 [Skills 概述](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview#how-skills-work)。

## 有效技能检查清单

分享技能之前，验证：

### 核心质量

- [ ] 描述具体并包含关键词
- [ ] 描述同时包含技能做什么和何时使用
- [ ] SKILL.md 正文少于 500 行
- [ ] 额外细节位于独立文件（如需要）
- [ ] 没有时间敏感信息（或位于“旧模式”章节）
- [ ] 全文术语一致
- [ ] 示例具体，不抽象
- [ ] 文件引用保持一层深度
- [ ] 适当使用渐进披露
- [ ] 工作流步骤清晰

### 代码和脚本

- [ ] 脚本解决问题，而不是甩锅给代理
- [ ] 错误处理明确且有帮助
- [ ] 没有“巫术常量”（所有值都有理由）
- [ ] 必需包列在指令中，并验证可用
- [ ] 脚本有清晰文档
- [ ] 没有 Windows 风格路径（全部使用正斜杠）
- [ ] 关键操作有验证步骤
- [ ] 质量关键任务包含反馈循环

### 测试

- [ ] 至少创建三个评估
- [ ] 使用 Haiku、Sonnet 和 Opus 测试
- [ ] 使用真实场景测试
- [ ] 纳入团队反馈（如适用）

## 下一步

<CardGroup cols={2}>
  <Card title="开始使用 Agent Skills" icon="rocket" href="https://platform.claude.com/docs/en/agents-and-tools/agent-skills/quickstart">
    创建你的第一个技能
  </Card>

  <Card title="在 Claude Code 中使用技能" icon="terminal" href="https://code.claude.com/docs/en/skills">
    在 Claude Code 中创建和管理技能
  </Card>

  <Card title="通过 API 使用技能" icon="code" href="https://platform.claude.com/docs/en/build-with-claude/skills-guide">
    以编程方式上传和使用技能
  </Card>
</CardGroup>
