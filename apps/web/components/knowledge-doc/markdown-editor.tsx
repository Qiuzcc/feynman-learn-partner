'use client'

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
    crepeRef.current = crepe
    crepe.on(listener => {
      listener.markdownUpdated((_ctx, markdown) => {
        onChangeRef.current(markdown)
      })
    })
    syncedReadOnlyRef.current = readOnly
    void crepe.create().then(() => {
      if (syncedReadOnlyRef.current) void crepe.setReadonly(true)
    })

    return () => {
      void crepe.destroy()
      crepeRef.current = null
    }
  }, [])

  useEffect(() => {
    if (syncedReadOnlyRef.current === readOnly) return

    syncedReadOnlyRef.current = readOnly
    void crepeRef.current?.setReadonly(readOnly)
  }, [readOnly])

  return <div ref={rootRef} className="h-full overflow-y-auto" />
}
