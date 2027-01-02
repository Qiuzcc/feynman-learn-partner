import { Spinner } from '@/components/ui/feedback'
import { useLayoutEffect, useRef, useState } from 'react'

type Props = {
  title: string
  onClose: () => void
  onSave: (title: string) => Promise<boolean> | void
}

export function DocumentNameInput({ title, onClose, onSave }: Props) {
  const [saving, setSaving] = useState(false)
  const failed = useRef<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])

  return (
    <span className="relative flex w-full min-w-0 items-center">
      <input
        ref={input}
        aria-label="文档名称"
        className="h-8 w-full min-w-0 rounded-md border border-primary bg-background px-2 text-meta font-medium text-foreground disabled:pr-8 outline-none focus:ring-2 focus:ring-primary/20"
        aria-busy={saving}
        disabled={saving}
        defaultValue={title}
        onClick={event => event.stopPropagation()}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return
          if (event.key !== 'Enter' && event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          // 统一由失焦结束编辑，避免 Enter 和 blur 分别写入。
          failed.current = null
          if (event.key === 'Escape') event.currentTarget.value = title
          event.currentTarget.blur()
        }}
        onBlur={async event => {
          const name = event.currentTarget.value.trim()
          if (!name || name === title) return onClose()
          if (saving || failed.current === name) return
          setSaving(true)
          if ((await onSave(name)) === false) {
            failed.current = name
            setSaving(false)
          } else onClose()
        }}
      />
      {saving && (
        <span className="absolute right-2 text-primary">
          <Spinner />
        </span>
      )}
    </span>
  )
}
