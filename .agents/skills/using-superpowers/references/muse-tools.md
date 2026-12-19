# Muse 工具映射

技能使用动作来描述操作（“派发子代理”“创建待办”“读取文件”）。在 Muse 中，这些动作对应以下工具。

| 技能要求的动作                                   | Muse 对应工具                                                     |
| ------------------------------------------------ | ----------------------------------------------------------------- |
| 读取文件                                         | `read_file`                                                       |
| 读取多个文件                                     | 多次调用 `read_file`，或使用 `search`                             |
| 创建新文件                                       | `write_file`                                                      |
| 编辑文件                                         | `edit_file`                                                       |
| 运行 shell 命令                                  | `bash`                                                            |
| 搜索文件内容                                     | `search`                                                          |
| 按名称查找文件                                   | 使用 `search` 并指定 `glob`                                       |
| 获取 URL 内容                                    | `web_fetch`                                                       |
| 搜索网页                                         | `web_search`                                                      |
| 调用技能                                         | 用 `read_file` 读取 `skills/<name>/SKILL.md`，或调用 `read_skill` |
| 派发子代理（`Subagent (general-purpose):` 模板） | 填充提示词后使用 `subagent_spawn`                                 |
| 任务跟踪（“创建待办”“标记完成”）                 | `write_todos` 或使用 `bash` 操作任务文件                          |
| 向用户提问                                       | `request_user_input`                                              |

## 指令文件

当技能提到“你的指令文件”时，在 Muse 中指项目根目录中的 **`CLAUDE.md`** 或 **`AGENTS.md`**。Muse 会在配置允许的位置分层加载这些文件。

## 调用技能

向 `read_skill` 传入技能目录中显示的 ID 或路径，也可以直接读取对应的 `SKILL.md`。插件钩子会在 `SessionStart` 时自动注入引导技能 `using-superpowers`，无需重复加载。

## 派发子代理

使用 `subagent_spawn` 将工作委托给隔离子代理。派发前先填充提示词模板（例如 `implementer-prompt.md`、`task-reviewer-prompt.md`）。如果没有可用的子代理工具，请在当前会话中内联完成工作，而不是编造工具调用。

## 任务跟踪

使用 `write_todos` 跟踪检查清单。为技能检查清单中的每一项创建一个待办，并在执行过程中标记为 in_progress/completed。如果 `write_todos` 不可用，请通过 `write_file`/`edit_file` 维护 Markdown 任务文件。
