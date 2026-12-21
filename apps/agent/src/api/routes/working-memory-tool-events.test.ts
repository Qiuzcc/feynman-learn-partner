import type { UIMessageChunk } from 'ai'
import { expect, it } from 'vitest'
import { filterWorkingMemoryToolEvents } from './working-memory-tool-events'

async function collect(chunks: UIMessageChunk[]) {
  const stream = new ReadableStream<UIMessageChunk>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      controller.close()
    },
  })
  const output: UIMessageChunk[] = []
  await filterWorkingMemoryToolEvents(stream).pipeTo(
    new WritableStream({
      write(chunk) {
        output.push(chunk)
      },
    }),
  )
  return output
}

it('按调用 ID 过滤交错的记忆参数、结果和错误，保留其他工具与全局错误', async () => {
  const toolName = 'updateWorkingMemory'
  const output = await collect([
    { type: 'tool-input-start', toolName, toolCallId: 'a' },
    { type: 'tool-input-start', toolName: 'setWorkingMemory', toolCallId: 'b' },
    { type: 'tool-input-delta', toolCallId: 'a', inputTextDelta: 'private' },
    { type: 'tool-input-delta', toolCallId: 'b', inputTextDelta: '{}' },
    { type: 'tool-input-available', toolName, toolCallId: 'c', input: {} },
    {
      type: 'tool-output-available',
      toolCallId: 'c',
      output: {},
      preliminary: true,
    },
    { type: 'tool-output-error', toolCallId: 'a', errorText: 'private' },
    { type: 'tool-output-error', toolCallId: 'b', errorText: 'visible' },
    { type: 'tool-output-available', toolCallId: 'c', output: {} },
    {
      type: 'tool-input-error',
      toolName,
      toolCallId: 'd',
      input: {},
      errorText: 'private',
    },
    { type: 'error', errorText: 'generation failed' },
  ])
  expect(output).toEqual([
    { type: 'tool-input-start', toolName: 'setWorkingMemory', toolCallId: 'b' },
    { type: 'tool-input-delta', toolCallId: 'b', inputTextDelta: '{}' },
    { type: 'tool-output-error', toolCallId: 'b', errorText: 'visible' },
    { type: 'error', errorText: 'generation failed' },
  ])
})

it('同一调用 ID 用于其他工具时不受之前的记忆更新影响', async () => {
  const toolCallId = 'call-1'
  const output = await collect([
    {
      type: 'tool-input-available',
      toolCallId,
      toolName: 'updateWorkingMemory',
      input: {},
    },
    { type: 'tool-output-denied', toolCallId },
    { type: 'finish-step' },
    { type: 'start-step' },
    {
      type: 'tool-input-available',
      toolCallId,
      toolName: 'updateWorkingMemoryV2',
      input: {},
    },
    { type: 'tool-output-available', toolCallId, output: 'ok' },
  ])
  expect(output.map(part => part.type)).toEqual([
    'finish-step',
    'start-step',
    'tool-input-available',
    'tool-output-available',
  ])
})
