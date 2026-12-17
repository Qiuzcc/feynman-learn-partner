# 根因追踪

## 概述

Bug 常常在调用堆栈深处显现（在错误目录中执行 git init、在错误位置创建文件、用错误路径打开数据库）。你的直觉是在错误出现的地方修复，但这是在治疗症状。

**核心原则：沿调用链逆向追踪，直到找到最初的触发点，然后在源头修复。**

## 何时使用

```dot
digraph when_to_use {
    "Bug 出现在堆栈深处？" [shape=diamond];
    "可以逆向追踪？" [shape=diamond];
    "在症状点修复" [shape=box];
    "追踪到最初触发点" [shape=box];
    "更好：同时添加纵深防御" [shape=box];

    "Bug 出现在堆栈深处？" -> "可以逆向追踪？" [label="是"];
    "可以逆向追踪？" -> "追踪到最初触发点" [label="是"];
    "可以逆向追踪？" -> "在症状点修复" [label="否 - 此路不通"];
    "追踪到最初触发点" -> "更好：同时添加纵深防御";
}
```

**在以下情况下使用：**

- 错误发生在执行深层，而不是入口点
- 堆栈跟踪显示很长的调用链
- 不清楚无效数据来自哪里
- 需要找出哪个测试或代码触发了问题

## 追踪流程

### 1. 观察症状

```
Error: git init failed in ~/project/packages/core
```

### 2. 找到直接原因
**什么代码直接导致了这个问题？**

```typescript
await execFileAsync('git', ['init'], { cwd: projectDir });
```

### 3. 追问：谁调用了它？

```typescript
WorktreeManager.createSessionWorktree(projectDir, sessionId)
  → 由 Session.initializeWorkspace() 调用
  → 由 Session.create() 调用
  → 由 Project.create() 中的测试调用
```

### 4. 持续向上追踪
**传入的是什么值？**

- `projectDir = ''`（空字符串！）
- 将空字符串作为 `cwd` 会解析为 `process.cwd()`
- 那就是源码目录！

### 5. 找到最初触发点
**空字符串来自哪里？**

```typescript
const context = setupCoreTest(); // 返回 { tempDir: '' }
Project.create('name', context.tempDir); // 在 beforeEach 之前访问！
```

## 添加堆栈跟踪

当你无法手动追踪时，添加 instrumentation：

```typescript
// 在问题操作之前
async function gitInit(directory: string) {
  const stack = new Error().stack;
  console.error('DEBUG git init:', {
    directory,
    cwd: process.cwd(),
    nodeEnv: process.env.NODE_ENV,
    stack,
  });

  await execFileAsync('git', ['init'], { cwd: directory });
}
```

**关键：** 在测试中使用 `console.error()`，不要使用 logger，因为 logger 可能不会输出

**运行并捕获：**

```bash
npm test 2>&1 | grep 'DEBUG git init'
```

**分析堆栈跟踪：**

- 查找测试文件名
- 找到触发调用的行号
- 识别模式（同一个测试？同一组参数？）

## 找出哪个测试造成了污染

如果测试期间出现了某些现象，但你不知道是哪个测试导致的：

使用本目录中的二分查找脚本 `find-polluter.sh`：

```bash
bash ./find-polluter.sh '.git' 'src/**/*.test.ts'
```

它会逐个运行测试，并在遇到第一个污染源时停止。用法请参阅脚本。

## 真实示例：空的 projectDir

**症状：** 在 `packages/core/`（源码目录）中创建了 `.git`

**追踪链：**

1. `git init` 在 `process.cwd()` 中运行 ← cwd 参数为空
2. WorktreeManager 收到空的 projectDir
3. Session.create() 传入了空字符串
4. 测试在 beforeEach 之前访问了 `context.tempDir`
5. setupCoreTest() 最初返回 `{ tempDir: '' }`

**根因：** 顶层变量初始化时访问了空值

**修复：** 将 tempDir 改为 getter，如果在 beforeEach 之前访问就抛出异常

**同时添加了纵深防御：**

- 第 1 层：Project.create() 验证目录
- 第 2 层：WorkspaceManager 验证非空
- 第 3 层：NODE_ENV 防护拒绝在 tmpdir 之外执行 git init
- 第 4 层：在 git init 前记录堆栈跟踪

## 关键原则

```dot
digraph principle {
    "找到直接原因" [shape=ellipse];
    "可以再向上追踪一层？" [shape=diamond];
    "逆向追踪" [shape=box];
    "这就是源头吗？" [shape=diamond];
    "在源头修复" [shape=box];
    "在每一层添加验证" [shape=box];
    "Bug 不可能发生" [shape=doublecircle];
    "绝不只修复症状" [shape=octagon, style=filled, fillcolor=red, fontcolor=white];

    "找到直接原因" -> "可以再向上追踪一层？";
    "可以再向上追踪一层？" -> "逆向追踪" [label="是"];
    "可以再向上追踪一层？" -> "绝不只修复症状" [label="否"];
    "逆向追踪" -> "这就是源头吗？";
    "这就是源头吗？" -> "逆向追踪" [label="否 - 继续追踪"];
    "这就是源头吗？" -> "在源头修复" [label="是"];
    "在源头修复" -> "在每一层添加验证";
    "在每一层添加验证" -> "Bug 不可能发生";
}
```

**绝不要在错误出现的地方直接修复。** 逆向追踪，找到最初的触发点。

## 堆栈跟踪技巧

**在测试中：** 使用 `console.error()`，不要使用 logger，因为 logger 可能被抑制
**在操作之前：** 在危险操作之前记录日志，而不是在它失败之后
**包含上下文：** 目录、cwd、环境变量、时间戳
**捕获堆栈：** `new Error().stack` 会显示完整调用链

## 实际影响

来自调试会话（2025-10-03）：

- 通过 5 层追踪找到根因
- 在源头修复（getter 验证）
- 添加了 4 层防御
- 1847 个测试通过，零污染
