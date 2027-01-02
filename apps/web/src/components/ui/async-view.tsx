import { Button } from './button'
import { LoadError, LoadingState, LoadingSpinner } from './feedback'
import { useEffect, useState, type ComponentType } from 'react'

// 只缓存模块，不保存调用方的 props、身份或未挂载视图。
export function createAsyncView<P extends object>(
  load: () => Promise<{ default: ComponentType<P> }>,
  label: string,
  layout: 'page' | 'compact' | 'startup' = 'page',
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
    if (typeof current === 'string') {
      const compact = layout === 'compact'
      return (
        <div
          data-async-pending
          className={
            compact
              ? 'w-full'
              : layout === 'startup'
                ? 'flex h-dvh w-full flex-col overflow-auto'
                : 'flex h-full min-h-0 w-full flex-1 flex-col overflow-auto'
          }
        >
          {current === 'failed' ? (
            <LoadError
              compact={compact}
              title={label + '加载失败'}
              detail={
                compact
                  ? '请检查网络连接后再试。'
                  : '请检查网络后重试。如果仍然失败，可以刷新页面。'
              }
              retry={() => setCurrent('loading')}
            >
              {!compact && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    if (
                      window.confirm(
                        '刷新可能丢失未保存的内容。确认已备份并刷新页面？',
                      )
                    )
                      window.location.reload()
                  }}
                >
                  刷新页面
                </Button>
              )}
            </LoadError>
          ) : layout === 'startup' ? (
            <LoadingState>正在加载{label}…</LoadingState>
          ) : (
            <LoadingSpinner label={'正在加载' + label + '…'} />
          )}
        </div>
      )
    }
    const Loaded = current
    return <Loaded {...props} />
  }
  return { View, preload }
}
