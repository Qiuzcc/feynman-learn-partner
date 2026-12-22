import { useEffect, useState, type ComponentType } from 'react'

// 只缓存模块，不保存调用方的 props、身份或未挂载视图。
export function createAsyncView<P extends object>(
  load: () => Promise<{ default: ComponentType<P> }>,
  label: string,
) {
  let cached: ComponentType<P> | undefined
  let request: Promise<void> | undefined

  function preload(): Promise<void> {
    request ??= Promise.resolve()
      .then(load)
      .then(
        module => {
          cached = module.default
        },
        error => {
          request = undefined
          throw error
        },
      )
    return request
  }

  function View(props: P) {
    const [current, setCurrent] = useState<
      ComponentType<P> | 'loading' | 'failed'
    >(() => cached ?? 'loading')
    useEffect(() => {
      if (current !== 'loading') return
      let active = true
      void preload().then(
        () => {
          if (active) setCurrent(() => cached!)
        },
        () => {
          if (active) setCurrent('failed')
        },
      )
      return () => {
        active = false
      }
    }, [current])
    if (current === 'failed')
      return (
        <div data-async-pending role="alert" className="p-4 text-meta">
          {label}加载失败，请检查网络后
          <button
            type="button"
            className="underline"
            onClick={() => setCurrent('loading')}
          >
            重试
          </button>
          。若仍失败，请先复制未保存的内容，再刷新页面。
        </div>
      )
    if (typeof current === 'string')
      return (
        <div
          data-async-pending
          role="status"
          className="p-2 text-meta text-muted-foreground"
        >
          正在加载{label}…
        </div>
      )
    const Loaded = current
    return <Loaded {...props} />
  }
  return { View, preload }
}
