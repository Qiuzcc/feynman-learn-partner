# Antigravity CLI（`agy`）工具映射

技能使用动作来描述操作（“派发子代理”“创建待办”“读取文件”）。在 Antigravity CLI（`agy`）中，这些动作对应以下工具。

| 技能要求的动作                                   | Antigravity CLI 对应工具                                                                                                                                           |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 派发子代理（`Subagent (general-purpose):` 模板） | 使用 `invoke_subagent` 并指定内置 `TypeName`——完整能力工作使用 `self`，只读工作使用 `research`                                                                     |
| 任务跟踪（“创建待办”“标记完成”）                 | 使用 **任务工件**——通过 `write_to_file` 设置 `IsArtifact: true` 和 `ArtifactType: "task"`（参见[任务跟踪](#任务跟踪)）。**不是** `manage_task`，后者管理后台进程。 |

## 任务跟踪

Antigravity **没有待办工具**（`manage_task` 管理后台进程——`list`、`kill`、`status`、`send_input`——它**不是**检查清单）。当技能要求创建待办列表或跟踪任务时，维护一个 **任务工件**：使用 `write_to_file` 保存 Markdown 检查清单（设置 `IsArtifact: true`、`ArtifactMetadata.ArtifactType: "task"`），并在执行过程中使用 `replace_file_content` / `multi_replace_file_content` 编辑。

在任何多步骤任务开始时，创建任务工件，列出计划中的每一步。每完成一步，编辑工件并标记为完成（`- [x]`）。如果计划发生变化，更新检查清单。保持其最新——它是判断剩余工作的唯一事实来源；当对话变长后，在开始每一步之前重新阅读它。
