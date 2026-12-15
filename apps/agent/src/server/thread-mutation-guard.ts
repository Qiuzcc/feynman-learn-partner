const threadOwners = new Map<string, symbol>()

export class ThreadMutationConflictError extends Error {
  readonly status = 409
  readonly code = 'THREAD_MUTATION_IN_PROGRESS'

  constructor(threadId: string) {
    super('Thread mutation already in progress')
    this.name = 'ThreadMutationConflictError'
    this.threadId = threadId
  }

  readonly threadId: string
}

export function acquireThreadMutation(threadId: string): () => void {
  const owner = Symbol(threadId)
  if (threadOwners.has(threadId)) {
    throw new ThreadMutationConflictError(threadId)
  }
  threadOwners.set(threadId, owner)

  let released = false
  return () => {
    if (released) return
    released = true
    if (threadOwners.get(threadId) === owner) {
      threadOwners.delete(threadId)
    }
  }
}

export function withStreamFinally<T>(
  stream: ReadableStream<T>,
  onFinally: () => void,
): ReadableStream<T> {
  const reader = stream.getReader()
  let finalized = false
  const finalize = async () => {
    if (finalized) return
    finalized = true
    await onFinally()
  }

  return new ReadableStream<T>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (done) {
          controller.close()
          await finalize()
          return
        }
        controller.enqueue(value)
      } catch (error) {
        controller.error(error)
        await finalize()
      }
    },
    async cancel(reason) {
      try {
        await reader.cancel(reason)
      } finally {
        await finalize()
      }
    },
  })
}
