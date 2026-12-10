'use client'

import { Crepe } from '@milkdown/crepe'
import { useEffect, useRef } from 'react'

import '@milkdown/crepe/theme/common/style.css'
import '@milkdown/crepe/theme/frame.css'

export type MarkdownEditorProps = {
  defaultValue: string
  onChange: (markdown: string) => void
}

export function MarkdownEditor({
  defaultValue,
  onChange,
}: MarkdownEditorProps) {
  const rootRef = useRef<HTMLDivElement | null>(null)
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
    })
    crepe.on(listener => {
      listener.markdownUpdated((_ctx, markdown) => {
        onChangeRef.current(markdown)
      })
    })
    void crepe.create()

    return () => {
      void crepe.destroy()
    }
  }, [])

  return <div ref={rootRef} className="h-full overflow-y-auto" />
}
