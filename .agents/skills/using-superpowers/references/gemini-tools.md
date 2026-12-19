# Gemini CLI 工具映射

技能使用动作来描述操作（“派发子代理”“创建待办”“读取文件”）。在 Gemini CLI 中，这些动作对应以下工具。

| 技能要求的动作                                   | Gemini CLI 对应工具                                                                                                   |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| 读取文件                                         | `read_file`                                                                                                           |
| 一次读取多个文件                                 | `read_many_files`                                                                                                     |
| 创建新文件                                       | `write_file`                                                                                                          |
| 编辑文件                                         | `replace`                                                                                                             |
| 运行 shell 命令                                  | `run_shell_command`                                                                                                   |
| 搜索文件内容                                     | `grep_search`                                                                                                         |
| 按名称查找文件                                   | `glob`                                                                                                                |
| 列出文件和子目录                                 | `list_directory`                                                                                                      |
| 获取 URL 内容                                    | `web_fetch`                                                                                                           |
| 搜索网页                                         | `google_web_search`                                                                                                   |
| 调用技能                                         | `activate_skill`                                                                                                      |
| 派发子代理（`Subagent (general-purpose):` 模板） | `invoke_agent`，设置 `agent_name: "generalist"`（也可通过 `@generalist` 聊天语法调用，参见[子代理支持](#子代理支持)） |
| 多次并行派发                                     | 在同一回应中多次调用 `invoke_agent`                                                                                   |
| 任务跟踪（“创建待办”“标记完成”）                 | 若当前会话提供 `write_todos`，使用它跟踪 pending、in_progress、completed、cancelled、blocked 等状态                   |

## 指令文件

当技能提到“你的指令文件”时，在 Gemini CLI 中指 **`GEMINI.md`**。Gemini CLI 会分层加载 `GEMINI.md`：全局文件位于 `~/.gemini/GEMINI.md`，项目级文件位于工作区目录及其祖先目录中；当工具访问这些目录中的文件时，还会加载子目录中的 `GEMINI.md`。

## 个人技能目录

用户级技能位于 **`~/.gemini/skills/`**，**`~/.agents/skills/`** 是跨运行框架的别名（与 Codex 和 Copilot CLI 共享）。当同一作用域下两个目录同时存在时，`.agents/skills/` 优先。每个技能都是一个子目录，其中包含 `SKILL.md`（带有 `name` 和 `description` 前置元数据）。

## 子代理支持

Gemini CLI 通过 `invoke_agent` 工具派发子代理，该工具接收 `agent_name` 和 `prompt` 参数。同一派发操作也提供聊天语法快捷方式：输入 `@generalist <prompt>` 等价于调用 `invoke_agent` 并设置 `agent_name: "generalist"`。内置代理名称包括 `generalist`、`cli_help`、`codebase_investigator`，以及启用浏览器工具时的 `browser_agent`。

技能使用 `Subagent (general-purpose):` 进行派发，并引用提示词模板文件（例如 `superpowers:subagent-driven-development` 的 `./implementer-prompt.md`）或提供内联提示词。在 Gemini CLI 中：

| 技能派发形式                                                      | Gemini CLI 对应方式                                                                     |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 引用 `*-prompt.md` 模板（实现者、任务审查者、代码审查者等）       | 填充模板，然后调用 `invoke_agent`，设置 `agent_name: "generalist"` 并传入填充后的提示词 |
| 引用 `superpowers:requesting-code-review` 的 `./code-reviewer.md` | 调用 `invoke_agent`，设置 `agent_name: "generalist"` 并传入填充后的审查模板             |
| 内联提示词（未引用模板）                                          | 调用 `invoke_agent`，设置 `agent_name: "generalist"` 并传入你的内联提示词               |

### 填充提示词

技能提供的提示词模板包含 `{WHAT_WAS_IMPLEMENTED}` 或 `[任务完整文本]` 等占位符。在将完整提示词传给 `invoke_agent` 之前，先填充所有占位符。提示词模板本身包含代理角色、审查标准和预期输出格式，子代理会遵循它。

### 并行派发

Gemini CLI 支持并行派发子代理。在同一回应中多次调用 `invoke_agent`（或在同一个提示词中多次使用 `@generalist`），即可并行运行相互独立的子代理工作。让有依赖关系的任务保持顺序执行，但不要为了保持更简单的历史记录而把独立的子代理任务串行化。

## 其他 Gemini CLI 工具

以下是 Gemini CLI 特有的工具：

| 工具                                                                                                                                  | 用途                                           |
| ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `get_internal_docs`                                                                                                                   | 查找 Gemini CLI 自带的文档                     |
| `ask_user`                                                                                                                            | 向用户提出结构化问题（文本、单选、多选）       |
| `enter_plan_mode` / `exit_plan_mode`                                                                                                  | 进入和退出只读计划模式                         |
| `update_topic`                                                                                                                        | 更新当前对话的主题或战略意图元数据             |
| `complete_task`                                                                                                                       | 表示 Gemini 子代理已完成，并将结果返回给父代理 |
| `tracker_create_task`、`tracker_update_task`、`tracker_get_task`、`tracker_list_tasks`、`tracker_add_dependency`、`tracker_visualize` | 支持依赖关系和可视化的丰富任务跟踪器           |
| `read_mcp_resource`、`list_mcp_resources`                                                                                             | MCP 资源访问                                   |
