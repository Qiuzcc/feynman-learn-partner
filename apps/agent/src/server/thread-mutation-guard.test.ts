import { describe, expect, it, vi } from 'vitest'

import {
  acquireThreadMutation,
  ThreadMutationConflictError,
  withStreamFinally,
} from './thread-mutation-guard'

async function readAll<T>(stream: ReadableStream<T>): Promise<T[]> {
  const reader = stream.getReader()
  const values: T[] = []
  while (true) {
    const { done, value } = await reader.read()
    if (done) return values
    values.push(value)
  }
}

describe('acquireThreadMutation', () => {
  it('serializes mutations per thread and releases idempotently', () => {
    const release = acquireThreadMutation('thread-a')

    expect(() => acquireThreadMutation('thread-a')).toThrow(
      ThreadMutationConflictError,
    )
    expect(() => acquireThreadMutation('thread-b')).not.toThrow()

    release()
    release()
    const nextRelease = acquireThreadMutation('thread-a')
    nextRelease()
  })

  it('does not let a stale release unlock a newer owner', () => {
    const firstRelease = acquireThreadMutation('thread-a')
    firstRelease()
    const secondRelease = acquireThreadMutation('thread-a')
    firstRelease()

    expect(() => acquireThreadMutation('thread-a')).toThrow(
      ThreadMutationConflictError,
    )
    secondRelease()
    expect(() => acquireThreadMutation('thread-a')).not.toThrow()
  })
})

describe('withStreamFinally', () => {
  it('runs cleanup once after normal completion', async () => {
    const onFinally = vi.fn()
    const stream = new ReadableStream<number>({
      start(controller) {
        controller.enqueue(1)
        controller.close()
      },
    })

    await expect(readAll(withStreamFinally(stream, onFinally))).resolves.toEqual([
      1,
    ])
    expect(onFinally).toHaveBeenCalledTimes(1)
  })

  it('runs cleanup once when the source errors', async () => {
    const onFinally = vi.fn()
    const stream = new ReadableStream<number>({
      start(controller) {
        controller.error(new Error('stream failed'))
      },
    })

    await expect(readAll(withStreamFinally(stream, onFinally))).rejects.toThrow(
      'stream failed',
    )
    expect(onFinally).toHaveBeenCalledTimes(1)
  })

  it('runs cleanup once when the consumer cancels', async () => {
    const onFinally = vi.fn()
    const stream = new ReadableStream<number>({
      start(controller) {
        controller.enqueue(1)
      },
    })
    const reader = withStreamFinally(stream, onFinally).getReader()

    await reader.cancel()
    expect(onFinally).toHaveBeenCalledTimes(1)
  })
})
