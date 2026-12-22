import { useEffect, useSyncExternalStore, type ComponentType } from 'react'

// 只缓存模块，不保存调用方的 props、身份或未挂载视图。
export function createAsyncView<P extends object>(
  load: () => Promise<{ default: ComponentType<P> }>,
  label: string,
) {
  type State = 'idle' | 'loading' | 'failed' | ComponentType<P>
  let state: State = 'idle'
  let request: Promise<void> | undefined
  const listeners = new Set<() => void>()
  function subscribe(listener: () => void) {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
  function publish(next: State) {
    state = next
    listeners.forEach(notify => notify())
  }
  function preload(): Promise<void> {
    if (request) return request
    request = Promise.resolve()
      .then(load)
      .then(
        module => publish(module.default),
        error => {
          request = undefined
          publish('failed')
          throw error
        },
      )
    publish('loading')
    return request
  }
  function start() {
    void preload().catch(() => {
      /* 失败由当前可见区域呈现。 */
    })
  }
  function View(props: P) {
    const current = useSyncExternalStore(subscribe, () => state)
    useEffect(() => {
      if (current === 'idle') start()
    }, [current])
    if (current === 'failed')
      return (
        <div role="alert" className="p-4 text-meta">
          {label}加载失败，请检查网络后
          <button type="button" className="underline" onClick={start}>
            重试
          </button>
          。若仍失败，请先复制未保存的内容，再刷新页面。
        </div>
      )
    if (typeof current === 'string')
      return (
        <div role="status" className="p-2 text-meta text-muted-foreground">
          正在加载{label}…
        </div>
      )
    const Loaded = current
    return <Loaded {...props} />
  }
  return { View, preload }
}
