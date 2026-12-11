import { Crepe } from '@milkdown/crepe'
import { useEffect, useRef } from 'react'

import '@milkdown/crepe/theme/common/style.css'
import '@milkdown/crepe/theme/frame.css'

export type MarkdownEditorProps = {
  defaultValue: string
  onChange: (markdown: string) => void
  readOnly?: boolean
  minimal?: boolean
}

export function MarkdownEditor({
  defaultValue,
  onChange,
  readOnly = false,
  minimal = false,
}: MarkdownEditorProps) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const crepeRef = useRef<Crepe | null>(null)
  const syncedReadOnlyRef = useRef(false)
  const readyRef = useRef(false)
  const onChangeRef = useRef(onChange)
  const initialValueRef = useRef(defaultValue)

  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    const root = rootRef.current
    if (!root) return

    const crepe = new Crepe({
      root,
      defaultValue: initialValueRef.current,
      ...(minimal
        ? {
            features: {
              [Crepe.Feature.Toolbar]: false,
              [Crepe.Feature.BlockEdit]: false,
            },
          }
        : {}),
    })
    let disposed = false
    readyRef.current = false
    crepeRef.current = crepe
    crepe.on(listener => {
      listener.markdownUpdated((_ctx, markdown) => {
        if (!disposed) onChangeRef.current(markdown)
      })
    })
    syncedReadOnlyRef.current = readOnly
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

  return <div ref={rootRef} className="h-full overflow-y-auto" />
}
