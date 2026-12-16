---
name: finishing-a-development-branch
description: 在实现完成、所有测试通过、需要决定如何整合工作时使用
---

# 完成开发分支

## 概述

**核心原则：验证测试 → 检测环境 → 提供选项 → 执行选择 → 清理。**

**开始时宣布：**“我正在使用 finishing-a-development-branch 技能完成这项工作。”

## 第 1 步：验证测试

运行项目完整测试套件（`npm test` / `cargo test` / `pytest` / `go test ./...`）。

**如果测试失败**，报告失败并停止，菜单必须在测试套件通过之后出现：

```
测试失败（<N> 个失败）。完成前必须修复：

[展示失败]
```

**如果测试通过：** 继续第 2 步。

## 第 2 步：检测环境

```bash
GIT_DIR=$(cd "$(git rev-parse --git-dir)" 2>/dev/null && pwd -P)
GIT_COMMON=$(cd "$(git rev-parse --git-common-dir)" 2>/dev/null && pwd -P)
# 现在仍在工作区内时捕获，第 5 步会在清理（第 6 步）需要此值之前切换目录
WORKTREE_PATH=$(git rev-parse --show-toplevel)
```

这决定显示哪个菜单以及如何清理：

| 状态 | 菜单 | 清理 |
|-------|------|---------|
| `GIT_DIR == GIT_COMMON`（普通仓库） | 标准 3 个选项 | 没有 worktree 需要清理 |
| `GIT_DIR != GIT_COMMON`，具名分支 | 标准 3 个选项 | 基于来源判断（见第 6 步） |
| `GIT_DIR != GIT_COMMON`，detached HEAD | 精简为 2 个选项（不合并） | 由外部管理，保持原位 |

## 第 3 步：确定基线分支

基线分支就是这项工作从哪个分支分出，通常在计划、对话或分支上游中说明。如果尚不清楚，询问：“此分支从 <你的最佳猜测> 分出，对吗？”合并前先确认：合并到错误基线的撤销成本很高。

## 第 4 步：提供选项

**普通仓库和具名分支 worktree，准确提供以下 3 个选项：**

```
实现完成。你希望怎么做？

1. 在本地合并回 <基线分支>
2. 推送并创建 Pull Request
3. 保持分支原样（我稍后处理）

选择哪个选项？
```

**Detached HEAD，准确提供以下 2 个选项：**

```
实现完成。你当前处于 detached HEAD（外部管理的工作区）。

1. 作为新分支推送并创建 Pull Request
2. 保持原样（我稍后处理）

选择哪个选项？
```

菜单必须完全按原文展示，简洁，并且每个选项都来自上述列表。只有当用户明确要求时才丢弃工作（见下文“如果用户要求丢弃工作”）。等待他们回答，整合决策由用户做出。

## 第 5 步：执行选择

### 选项 1：在本地合并

```bash
# 获取主仓库根目录，以确保 CWD 安全
MAIN_ROOT=$(git -C "$(git rev-parse --git-common-dir)/.." rev-parse --show-toplevel)
cd "$MAIN_ROOT"

# 先合并，在删除任何内容之前验证成功
git checkout <基线分支>
git pull
git merge <功能分支>

# 在合并结果上验证测试
<测试命令>
```

如果合并结果上的测试失败：停下来，保留 worktree 和分支，并进行调查。尚未推送任何内容，因此合并是本地操作，可以恢复。

合并结果测试通过后：清理 worktree（第 6 步），然后删除分支：

```bash
git branch -d <功能分支>
```

### 选项 2：推送并创建 PR

```bash
git push -u origin <功能分支>
# 从 detached HEAD 创建时，在远程命名新分支：
# git push origin HEAD:refs/heads/<新分支>
```

然后使用代码托管平台的工具，针对 <基线分支> 创建 pull/merge request：如果有 CLI 就使用 CLI，否则使用推送时大多数平台打印的创建 URL。遵循仓库的 PR 模板和约定（如果有），并向用户报告 URL。

保留 worktree，用户会在其中根据 PR 反馈继续迭代。

### 选项 3：保持原样

报告：“保留分支 <名称>。Worktree 保留在 <路径>。”

### 如果用户要求丢弃工作

此路径仅用于回应用户明确要求扔掉工作的请求。先确认：

```
这将永久删除：
- 分支 <名称>
- 所有提交：<提交列表>
- 位于 <路径> 的 worktree

输入 'discard' 以确认。
```

等待完全一致的确认。收到后：

```bash
MAIN_ROOT=$(git -C "$(git rev-parse --git-common-dir)/.." rev-parse --show-toplevel)
cd "$MAIN_ROOT"
```

然后清理 worktree（第 6 步），并强制删除分支：

```bash
git branch -D <功能分支>
```

## 第 6 步：清理工作区

**适用于选项 1 和已确认的丢弃。** 选项 2 和 3 始终保留 worktree。两者的调用方都已经切换到主仓库根目录，因为 worktree 删除必须从 worktree 外部运行，并使用第 2 步在切换目录之前捕获的 `GIT_DIR`/`GIT_COMMON`/`WORKTREE_PATH` 值。

**如果 `GIT_DIR == GIT_COMMON`：** 普通仓库，没有 worktree 需要清理。完成。

**如果 `WORKTREE_PATH` 位于 `.worktrees/` 或 `worktrees/` 下：** 此 worktree 由 Superpowers 创建，由我们负责清理：

```bash
git worktree remove "$WORKTREE_PATH"
git worktree prune  # 自愈：清理任何过期注册
```

**如果删除被拒绝**（`contains modified or untracked files`）：worktree 中存在仅此一份的文件，可能是未提交的计划、笔记或临时工作。绝不主动使用 `--force`。向用户展示风险并询问：

```bash
git -C "$WORKTREE_PATH" status --porcelain -uall
```

```
Worktree 删除被拒绝，以下文件从未提交：

<文件列表>

1. 清理前提交到 <分支>
2. 将它们移动到 <主仓库根目录>
3. 删除它们（不可恢复）

选择哪个？
```

执行选择后，删除 worktree。

**否则：** 此工作区由宿主环境拥有，保持原位。如果你的平台提供工作区退出工具，使用它。

## 快速参考

| 选项 | 合并 | 推送 | 保留 Worktree | 清理分支 |
|--------|-------|------|---------------|----------------|
| 1. 本地合并 | 是 | - | - | 是 |
| 2. 创建 PR | - | 是 | 是 | - |
| 3. 保持原样 | - | - | 是 | - |
| 丢弃（仅在明确要求时） | - | - | - | 是（强制） |

## 常见借口

| 借口 | 现实 |
|--------|---------|
| “本会话早些时候测试已经通过” | 在即将整合的目录树上运行套件。绿色运行只能证明它运行时的目录树。 |
| “他们显然希望合并” | 整合是用户的决定。提供菜单并等待。 |
| “他们似乎已经完成这个功能，我会提议丢弃它” | 菜单按原文已经完整。只有当用户明确说出丢弃时才丢弃。 |
| “‘对，把它删了’算确认” | 只有输入 `discard` 才授权删除。 |
| “PR 已创建，所以 worktree 现在是杂物” | PR 反馈会在该 worktree 中修复。它会保留到工作落地。 |
| “另一个 worktree 看起来过期了，我也清理它” | 只清理 `.worktrees/` 或 `worktrees/` 下的 worktree，其他都属于宿主。 |
| “删除被拒绝，`--force` 只是完成清理” | 拒绝意味着文件只存在于该 worktree。`--force` 会永久销毁它们。展示给用户并询问。 |
| “合并结果失败可能是偶发问题” | 合并结果失败会停止一切。调查期间保留分支和 worktree。 |
| “基线分支显然是 main” | 确认分叉点或询问。合并到错误基线的撤销成本很高。 |
| “推送被拒绝，强推可以解决” | 推送被拒绝说明远程已移动。先调查；只有用户明确要求时才强推。 |
