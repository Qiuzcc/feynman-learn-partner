# 基于条件的等待

## 概述

不稳定的测试常常用任意延迟来猜测时序。这会制造竞态条件：测试在快速机器上通过，但在高负载或 CI 环境中失败。

**核心原则：等待你真正关心的条件，而不是猜测它需要多长时间。**

## 何时使用

```dot
digraph when_to_use {
    "测试使用了 setTimeout/sleep？" [shape=diamond];
    "正在测试时序行为？" [shape=diamond];
    "记录为什么需要超时" [shape=box];
    "使用基于条件的等待" [shape=box];

    "测试使用了 setTimeout/sleep？" -> "正在测试时序行为？" [label="是"];
    "正在测试时序行为？" -> "记录为什么需要超时" [label="是"];
    "正在测试时序行为？" -> "使用基于条件的等待" [label="否"];
}
```

**在以下情况下使用：**

- 测试包含任意延迟（`setTimeout`、`sleep`、`time.sleep()`）
- 测试不稳定（有时通过，高负载时失败）
- 测试并行运行时会超时
- 需要等待异步操作完成

**在以下情况下不要使用：**

- 正在测试真实的时序行为（防抖、节流间隔）
- 如果使用任意超时，始终记录原因

## 核心模式

```typescript
// ❌ 之前：猜测时序
await new Promise(r => setTimeout(r, 50))
const result = getResult()
expect(result).toBeDefined()

// ✅ 之后：等待条件
await waitFor(() => getResult() !== undefined)
const result = getResult()
expect(result).toBeDefined()
```

## 快速模式

| 场景     | 模式                                                 |
| -------- | ---------------------------------------------------- |
| 等待事件 | `waitFor(() => events.find(e => e.type === 'DONE'))` |
| 等待状态 | `waitFor(() => machine.state === 'ready')`           |
| 等待数量 | `waitFor(() => items.length >= 5)`                   |
| 等待文件 | `waitFor(() => fs.existsSync(path))`                 |
| 复杂条件 | `waitFor(() => obj.ready && obj.value > 10)`         |

## 实现

通用轮询函数：

```typescript
async function waitFor<T>(
  condition: () => T | undefined | null | false,
  description: string,
  timeoutMs = 5000,
): Promise<T> {
  const startTime = Date.now()

  while (true) {
    const result = condition()
    if (result) return result

    if (Date.now() - startTime > timeoutMs) {
      throw new Error(`Timeout waiting for ${description} after ${timeoutMs}ms`)
    }

    await new Promise(r => setTimeout(r, 10)) // 每 10ms 轮询一次
  }
}
```

本目录中的 `condition-based-waiting-example.ts` 提供了完整实现，其中包含来自实际调试会话的领域特定辅助函数（`waitForEvent`、`waitForEventCount`、`waitForEventMatch`）。

## 常见错误

**❌ 轮询过快：** `setTimeout(check, 1)` 会浪费 CPU
**✅ 修复：** 每 10ms 轮询一次

**❌ 没有超时：** 如果条件永远不满足，循环将永不结束
**✅ 修复：** 始终设置超时，并给出清晰的错误信息

**❌ 数据陈旧：** 在循环前缓存状态
**✅ 修复：** 在循环内调用 getter 以获取最新数据

## 任意超时确实正确的情况

```typescript
// 工具每 100ms 跳动一次，需要 2 个跳动来验证部分输出
await waitForEvent(manager, 'TOOL_STARTED') // 首先：等待条件
await new Promise(r => setTimeout(r, 200)) // 然后：等待计时行为
// 200ms = 2 个 100ms 间隔，已有记录且合理
```

**要求：**

1. 先等待触发条件
2. 基于已知时序，而不是猜测
3. 用注释说明原因

## 实际影响

来自调试会话（2025-10-03）：

- 修复了 3 个文件中的 15 个不稳定测试
- 通过率：60% → 100%
- 执行时间：缩短 40%
- 不再出现竞态条件
