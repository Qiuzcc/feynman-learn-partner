import { useState } from 'react'

import {
  useFontSize,
  type FontSizePreference,
} from '@/components/appearance/font-size-provider'
import { SettingsPage, SettingsCard, SettingsFeedback } from './settings-ui'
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
    <SettingsPage
      title="外观"
      description="调整整个应用的显示比例，设置会自动保存。"
    >
      <SettingsCard title={<span id="font-size-title">字号</span>}>
        <fieldset aria-labelledby="font-size-title" className="min-w-0">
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
                        'grid h-10 min-w-20 place-items-center rounded-lg border px-3 text-body transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2',
                        selected
                          ? 'border-primary bg-primary-soft/50 text-primary'
                          : 'border-border text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {option.label}
                    </span>
                  </label>
                )
              })}
            </div>
            {feedback && (
              <div className="text-meta">
                <SettingsFeedback success={feedback} />
              </div>
            )}
          </div>
        </fieldset>
      </SettingsCard>
    </SettingsPage>
  )
}
