import { Crepe } from '@milkdown/crepe'
import { useEffect, useRef } from 'react'

import '@milkdown/crepe/theme/common/style.css'
import '@milkdown/crepe/theme/frame.css'
import './markdown-editor.css'

export type MarkdownEditorProps = {
  defaultValue: string
  onChange: (markdown: string) => void
  flushOnBlur?: boolean
  readOnly?: boolean
  hideToolbar?: boolean
  scrollable?: boolean
  minimal?: boolean
}

export function MarkdownEditor({
  defaultValue,
  onChange,
  flushOnBlur = false,
  readOnly = false,
  hideToolbar = false,
  scrollable = true,
  minimal = false,
}: MarkdownEditorProps) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const crepeRef = useRef<Crepe | null>(null)
  const syncedReadOnlyRef = useRef(readOnly)
  const readyRef = useRef(false)
  const onChangeRef = useRef(onChange)
  const initialValueRef = useRef(defaultValue)
  // 功能开关只在挂载时读取，避免重建编辑器丢失选区和编辑历史。
  const initialFeaturesRef = useRef(
    minimal || hideToolbar
      ? {
          [Crepe.Feature.Toolbar]: false,
          ...(minimal && { [Crepe.Feature.BlockEdit]: false }),
        }
      : undefined,
  )
  const initialFlushOnBlurRef = useRef(flushOnBlur)

  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    const root = rootRef.current
    if (!root) return

    const crepe = new Crepe({
      root,
      defaultValue: initialValueRef.current,
      features: initialFeaturesRef.current,
    })
    let disposed = false
    readyRef.current = false
    crepeRef.current = crepe
    crepe.on(listener => {
      listener.markdownUpdated((_ctx, markdown) => {
        if (!disposed) onChangeRef.current(markdown)
      })
      // 失焦后的操作可能立即读取草稿，不能等编辑器的防抖回调。
      if (initialFlushOnBlurRef.current) listener.blur(() => listener.flush())
    })
    void crepe
      .create()
      .then(() => {
        if (disposed) return
        readyRef.current = true
        return crepe.setReadonly(syncedReadOnlyRef.current)
      })
      .catch(() => {
        // Milkdown lifecycle failures must not become unhandled rejections,
        // especially when creation settles after teardown.
      })

    return () => {
      disposed = true
      void crepe.destroy().catch(() => {})
      crepeRef.current = null
    }
  }, [])

  useEffect(() => {
    if (syncedReadOnlyRef.current === readOnly) return

    syncedReadOnlyRef.current = readOnly
    // The create effect owns the initial readonly update. Later changes are
    // safe to apply once creation has completed.
    if (crepeRef.current && readyRef.current) {
      void Promise.resolve(crepeRef.current.setReadonly(readOnly)).catch(
        () => {},
      )
    }
  }, [readOnly])

  return (
    <div
      ref={rootRef}
      className={
        scrollable
          ? 'markdown-editor h-full overflow-y-auto'
          : 'markdown-editor'
      }
    />
  )
}
