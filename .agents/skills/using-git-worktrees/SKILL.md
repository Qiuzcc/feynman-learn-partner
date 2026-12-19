---
name: using-git-worktrees
description: 在需要与当前工作区隔离的功能开发开始时，或执行实现计划之前使用，通过原生工具或 git worktree 回退方案确保存在隔离工作区
---

# 使用 Git Worktree

## 概述

确保工作在隔离工作区中进行。优先使用平台原生 worktree 工具。只有在没有原生工具时，才回退到手动 git worktree。

**核心原则：先检测是否已有隔离，再使用原生工具，最后回退到 git。不要与运行框架对抗。**

**开始时宣布：**“我正在使用 using-git-worktrees 技能建立隔离工作区。”

## 第 0 步：检测现有隔离

**在创建任何内容之前，先检查你是否已经处于隔离工作区中。**

```bash
GIT_DIR=$(cd "$(git rev-parse --git-dir)" 2>/dev/null && pwd -P)
GIT_COMMON=$(cd "$(git rev-parse --git-common-dir)" 2>/dev/null && pwd -P)
BRANCH=$(git branch --show-current)
```

**子模块防护：** 在 git 子模块中，`GIT_DIR != GIT_COMMON` 同样成立。在得出“已经处于 worktree 中”的结论之前，先验证自己不在子模块中：

```bash
# 如果返回路径，说明你在子模块中，而不是 worktree，应按普通仓库处理
git rev-parse --show-superproject-working-tree 2>/dev/null
```

**如果 `GIT_DIR != GIT_COMMON`（并且不在子模块中）：** 你已经处于关联 worktree 中。跳到第 2 步（项目设置）。不要再创建另一个 worktree。

报告分支状态：

- 位于分支上：“已经处于 `<path>` 的隔离工作区，当前分支为 `<name>`。”
- Detached HEAD：“已经处于 `<path>` 的隔离工作区（detached HEAD，由外部管理）。需要在完成时创建分支。”

**如果 `GIT_DIR == GIT_COMMON`（或位于子模块中）：** 你处于普通仓库检出副本中。

你的用户是否已经在指令中表明了 worktree 偏好？如果没有，在创建 worktree 之前先征得同意：

> “你希望我建立隔离 worktree 吗？它可以保护当前分支免受变更影响。”

遵循已经声明的偏好，不要重复询问。如果用户拒绝同意，请在当前位置工作并跳到第 2 步。

## 第 1 步：创建隔离工作区

**有两种机制。请按此顺序尝试。**

### 1a. 原生 Worktree 工具（首选）

你的用户已经要求建立隔离工作区（第 0 步已获得同意）。你是否已经有创建 worktree 的方法？它可能是名为 `EnterWorktree`、`WorktreeCreate` 的工具，`/worktree` 命令，或 `--worktree` 参数。如果有，请使用它并跳到第 2 步。

原生工具会自动处理目录放置、分支创建和清理。在有原生工具的情况下使用 `git worktree add` 会创建运行框架无法查看或管理的幻影状态。

只有在没有原生 worktree 工具时，才继续执行第 1b 步。

### 1b. Git Worktree 回退方案

**仅在第 1a 步不适用时使用**，即没有原生 worktree 工具。使用 git 手动创建 worktree。

#### 目录选择

遵循以下优先级顺序。明确的用户偏好始终优于观察到的文件系统状态。

1. **检查指令中是否声明了 worktree 目录偏好。** 如果用户已经指定，直接使用，不要询问。

2. **检查是否已有项目本地 worktree 目录：**

   ```bash
   ls -d .worktrees 2>/dev/null     # 首选（隐藏目录）
   ls -d worktrees 2>/dev/null      # 备选
   ```

   如果找到，就使用它。如果两者都存在，`.worktrees` 优先。

3. **如果没有其他指导**，默认使用项目根目录下的 `.worktrees/`。

#### 安全验证（仅适用于项目本地目录）

**创建 worktree 之前，必须验证该目录已被忽略：**

```bash
git check-ignore -q .worktrees 2>/dev/null || git check-ignore -q worktrees 2>/dev/null
```

**如果未被忽略：** 添加到 `.gitignore`，提交该变更，然后继续。

**为什么关键：** 防止意外把 worktree 内容提交到仓库。

#### 创建 Worktree

```bash
# 根据所选位置确定路径
path="$LOCATION/$BRANCH_NAME"

git worktree add "$path" -b "$BRANCH_NAME"
cd "$path"
```

**沙箱回退：** 如果 `git worktree add` 因权限错误失败（沙箱拒绝），告知用户沙箱阻止了 worktree 创建，你改为在当前目录工作。然后在当前位置执行项目设置和基线测试。

## 第 2 步：项目设置

自动检测并运行适当的设置命令：

```bash
# Node.js
if [ -f package.json ]; then npm install; fi

# Rust
if [ -f Cargo.toml ]; then cargo build; fi

# Python
if [ -f requirements.txt ]; then pip install -r requirements.txt; fi
if [ -f pyproject.toml ]; then poetry install; fi

# Go
if [ -f go.mod ]; then go mod download; fi
```

## 第 3 步：验证干净基线

运行测试，确保工作区从干净状态开始：

```bash
# 使用适合项目的命令
npm test / cargo test / pytest / go test ./...
```

**如果测试失败：** 报告失败，并询问是继续还是先调查。

**如果测试通过：** 报告已准备就绪。

### 报告

```
Worktree 已就绪：<完整路径>
测试通过（<N> 个测试，0 个失败）
可以开始实现 <功能名称>
```

## 快速参考

| 情况                         | 操作                                     |
| ---------------------------- | ---------------------------------------- |
| 已经处于关联 worktree        | 跳过创建（第 0 步）                      |
| 位于子模块中                 | 按普通仓库处理（第 0 步防护）            |
| 有原生 worktree 工具         | 使用它（第 1a 步）                       |
| 没有原生工具                 | 使用 Git worktree 回退方案（第 1b 步）   |
| `.worktrees/` 已存在         | 使用它（验证已被忽略）                   |
| `worktrees/` 已存在          | 使用它（验证已被忽略）                   |
| 两者都存在                   | 使用 `.worktrees/`                       |
| 两者都不存在                 | 检查指令文件，然后默认使用 `.worktrees/` |
| 目录未被忽略                 | 添加到 `.gitignore` 并提交               |
| 创建时出现权限错误           | 回退到沙箱方案，在当前位置工作           |
| 基线测试失败                 | 报告失败并询问                           |
| 没有 package.json/Cargo.toml | 跳过依赖安装                             |

## 常见借口

| 借口                                    | 现实                                                                                                                 |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| “我显然不在 worktree 中，不需要检查”    | 执行第 0 步。运行框架创建的隔离和子模块都会骗过肉眼观察；检测命令可以给出确定结论。                                  |
| “`git worktree add` 比寻找原生工具更快” | 原生工具（如 `EnterWorktree`）负责目录放置、分支和清理。绕过它是头号错误，它会创建运行框架无法查看或管理的幻影状态。 |
| “worktree 目录肯定已经被忽略”           | 运行 `git check-ignore`。未被忽略的 worktree 目录会把整棵目录树提交到仓库。                                          |
| “任何目录名都可以”                      | 明确指令优于已有项目本地目录，已有目录优于 `.worktrees/` 默认值。                                                    |
| “工作区是全新的，基线测试可以等等”      | 脏基线会让后续每次失败都难以判断。现在就运行测试；是否在失败后继续由你的用户决定。                                   |
