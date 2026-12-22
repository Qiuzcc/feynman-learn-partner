type Connection = EventTarget & { saveData?: boolean }

function onIdle(run: (deadline?: IdleDeadline) => void) {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(run)
    return () => window.cancelIdleCallback(id)
  }
  const timer = window.setTimeout(run, 200)
  return () => window.clearTimeout(timer)
}

// 每次只派发一批。已经启动的 import 无法取消，释放后不再推进游标。
export function createIdlePreloader(
  loaders: readonly (() => Promise<void>)[],
  signal: AbortSignal,
) {
  const connection = (navigator as Navigator & { connection?: Connection })
    .connection
  let enabled = false
  let disposed = false
  let cursor = 0
  let running = false
  let pending: (() => void) | undefined

  function allowed() {
    return (
      enabled &&
      !disposed &&
      !signal.aborted &&
      document.visibilityState === 'visible' &&
      navigator.onLine !== false &&
      !connection?.saveData
    )
  }
  function schedule() {
    if (!allowed()) {
      pending?.()
      pending = undefined
      return
    }
    if (pending || running || cursor >= loaders.length) return
    const cancel = onIdle(deadline => {
      if (pending !== cancel) return
      pending = undefined
      if (!allowed()) return
      if (deadline && deadline.timeRemaining() <= 0) {
        schedule()
        return
      }
      void runBatch()
    })
    pending = cancel
  }
  async function runBatch() {
    running = true
    if (!cursor) performance.mark('web-idle-start')
    const batch = loaders.slice(cursor, cursor + 2)
    cursor += batch.length
    await Promise.allSettled(batch.map(async load => load()))
    running = false
    if (disposed) return
    if (cursor === loaders.length) {
      performance.mark('web-idle-end')
      dispose()
    } else schedule()
  }
  function dispose() {
    if (disposed) return
    disposed = true
    pending?.()
    pending = undefined
    signal.removeEventListener('abort', dispose)
    document.removeEventListener('visibilitychange', schedule)
    window.removeEventListener('online', schedule)
    window.removeEventListener('offline', schedule)
    connection?.removeEventListener('change', schedule)
  }
  if (loaders.length && !signal.aborted) {
    signal.addEventListener('abort', dispose)
    document.addEventListener('visibilitychange', schedule)
    window.addEventListener('online', schedule)
    window.addEventListener('offline', schedule)
    connection?.addEventListener('change', schedule)
  }
  return {
    setEnabled(value: boolean) {
      enabled = value
      schedule()
    },
    dispose,
  }
}
