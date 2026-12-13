import { useState } from 'react'

import {
  useFontSize,
  type FontSizePreference,
} from '@/components/appearance/font-size-provider'
import { cn } from '@/lib/utils'

const FONT_SIZE_OPTIONS: Array<{
  value: FontSizePreference
  label: string
}> = [
  { value: 'small', label: '小' },
  { value: 'standard', label: '标准' },
  { value: 'large', label: '大' },
]

export function AppearanceSettings() {
  const { fontSize, setFontSize } = useFontSize()
  const [feedback, setFeedback] = useState('')

  function selectFontSize(next: FontSizePreference) {
    setFontSize(next)
    const label = FONT_SIZE_OPTIONS.find(option => option.value === next)?.label
    setFeedback(`已切换为${label}字号`)
  }

  return (
    <section className="mx-auto max-w-[880px]">
      <div className="mb-6">
        <h1 className="text-title font-medium">外观</h1>
        <p className="mt-1 text-meta text-muted-foreground">
          调整整个应用的显示比例，设置会自动保存。
        </p>
      </div>

      <fieldset className="rounded-xl border bg-card p-5">
        <legend className="px-1 text-body font-medium">字号</legend>
        <div className="grid gap-3">
          <div className="flex flex-wrap gap-2">
            {FONT_SIZE_OPTIONS.map(option => {
              const selected = fontSize === option.value
              return (
                <label key={option.value} className="relative cursor-pointer">
                  <input
                    type="radio"
                    name="font-size"
                    value={option.value}
                    checked={selected}
                    onChange={() => selectFontSize(option.value)}
                    className="peer sr-only"
                  />
                  <span
                    className={cn(
                      'block rounded-md border px-3 py-2 text-body transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2',
                      selected
                        ? 'border-primary bg-muted text-foreground'
                        : 'border-border text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {option.label}
                  </span>
                </label>
              )
            })}
          </div>
          <p
            role="status"
            aria-live="polite"
            className="min-h-5 text-caption text-muted-foreground"
          >
            {feedback}
          </p>
        </div>
      </fieldset>
    </section>
  )
}
