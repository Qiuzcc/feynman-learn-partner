'use client'

import { MonitorIcon, MoonIcon, SunIcon } from 'lucide-react'
import { useTheme } from 'next-themes'
import { useSyncExternalStore } from 'react'

import { Button } from '@/components/ui/button'

export const THEME_CYCLE = ['light', 'dark', 'system'] as const

export type ThemePreference = (typeof THEME_CYCLE)[number]

const NEXT_THEME: Record<ThemePreference, ThemePreference> = {
  light: 'dark',
  dark: 'system',
  system: 'light',
}

const NEXT_LABEL: Record<ThemePreference, string> = {
  light: 'Switch to dark theme',
  dark: 'Switch to system theme',
  system: 'Switch to light theme',
}

const THEME_ICON = {
  light: SunIcon,
  dark: MoonIcon,
  system: MonitorIcon,
}

function normalizeTheme(theme: string | undefined): ThemePreference {
  return theme === 'light' || theme === 'dark' ? theme : 'system'
}

const subscribeMounted = () => () => {}
const getMountedOnClient = () => true
const getMountedOnServer = () => false

export function ThemeToggle() {
  const { theme, setTheme } = useTheme()
  const mounted = useSyncExternalStore(
    subscribeMounted,
    getMountedOnClient,
    getMountedOnServer,
  )

  const current = mounted ? normalizeTheme(theme) : 'system'
  const Icon = THEME_ICON[current]

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className="text-muted-foreground hover:text-foreground"
      aria-label={NEXT_LABEL[current]}
      title={NEXT_LABEL[current]}
      onClick={() => setTheme(NEXT_THEME[current])}
    >
      <Icon aria-hidden="true" />
    </Button>
  )
}
