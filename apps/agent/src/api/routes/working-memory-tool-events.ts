import type { UIMessageChunk } from 'ai'

export function filterWorkingMemoryToolEvents(
  stream: ReadableStream<UIMessageChunk>,
): ReadableStream<UIMessageChunk> {
  // 参数增量和执行结果只有调用 ID。每条回复单独跟踪，避免并发会话互相影响。
  const hiddenCalls = new Set<string>()
  return stream.pipeThrough(
    new TransformStream<UIMessageChunk, UIMessageChunk>({
      transform(chunk, controller) {
        if ('toolCallId' in chunk) {
          const { toolCallId } = chunk
          if ('toolName' in chunk) {
            if (chunk.toolName === 'updateWorkingMemory')
              hiddenCalls.add(toolCallId)
            else hiddenCalls.delete(toolCallId)
          }
          if (hiddenCalls.has(toolCallId)) return
        }
        controller.enqueue(chunk)
      },
    }),
  )
}
