'use client'

import { Button } from '@/components/ui/button'
import { useThemeCycle, type ThemePreference } from './use-theme-cycle'

const NEXT_LABEL: Record<ThemePreference, string> = {
  light: 'Switch to dark theme',
  dark: 'Switch to system theme',
  system: 'Switch to light theme',
}

export function ThemeToggle() {
  const { current, Icon, cycle } = useThemeCycle()

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className="text-muted-foreground hover:text-foreground"
      aria-label={NEXT_LABEL[current]}
      title={NEXT_LABEL[current]}
      onClick={cycle}
    >
      <Icon aria-hidden="true" />
    </Button>
  )
}
