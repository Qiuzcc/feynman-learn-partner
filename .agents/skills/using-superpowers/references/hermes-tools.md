# Hermes Agent 工具映射

技能使用动作来描述操作（“派发子代理”“创建待办”“读取文件”）。在 Hermes Agent 中，这些动作对应以下工具。

## 工具

| 技能要求的动作          | Hermes 工具                                         |
| ----------------------- | --------------------------------------------------- |
| 读取文件                | `read_file`                                         |
| 创建新文件              | `write_file`                                        |
| 编辑文件（定向补丁）    | `patch`                                             |
| 运行 shell 命令         | `terminal`                                          |
| 搜索文件内容            | `search_files`                                      |
| 按名称查找文件          | 使用 `terminal` 运行 `find`                         |
| 获取 URL 内容或读取网页 | `web_extract(urls=[...])`                           |
| 搜索网页                | `web_search(query=...)`                             |
| 派发子代理              | `delegate_task(goal=..., context=..., role="leaf")` |
| 任务跟踪                | `todo` 工具                                         |
| 调用技能                | `skill_view("superpowers:skill-name")`              |

## 指令文件

当技能提到“你的指令文件”时，在 Hermes Agent 中指项目目录中的 **`AGENTS.md`**，或位于 `~/.hermes/SOUL.md` 的全局 **`SOUL.md`**。

## 调用技能

Hermes Agent 提供 `skills` 工具集，包含 `skill_view` 和 `skills_list` 工具。要调用 superpowers 技能，请使用：

```
skill_view("superpowers:brainstorming")
skill_view("superpowers:test-driven-development")
```

如果 `skill_view` 找不到 superpowers 技能（在插件完全注册之前，它可能不会出现在目录中），请回退为直接读取 SKILL.md：

```
read_file(path="~/.hermes/plugins/superpowers/skills/<skill-name>/SKILL.md")
```

其他没有原生技能加载能力的运行框架也使用相同的回退机制。

## 派发子代理

使用 `delegate_task` 为并行或顺序工作流派发隔离子代理：

```
delegate_task(goal="...", context="...", role="leaf")
```

如果 `delegate_task` 不可用，请在当前会话中内联完成工作，而不是编造工具调用。

## 任务跟踪

使用 `todo` 工具跟踪会话内的任务。对于多代理任务板，如果可用，可使用 `hermes kanban` CLI。将较旧的 `TodoWrite` 引用视为任务跟踪动作。
