'use client'

import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react'
import { useTheme } from 'next-themes'
import { useSyncExternalStore } from 'react'

export const THEME_CYCLE = ['light', 'dark', 'system'] as const

export type ThemePreference = (typeof THEME_CYCLE)[number]

const THEME_ICON: Record<ThemePreference, LucideIcon> = {
  light: Sun,
  dark: Moon,
  system: Monitor,
}

function normalizeTheme(theme: string | undefined): ThemePreference {
  return theme === 'light' || theme === 'dark' ? theme : 'system'
}

const subscribeMounted = () => () => {}
const getMountedOnClient = () => true
const getMountedOnServer = () => false

/**
 * 主题循环：light → dark → system → light。
 *
 * 服务端与首帧按 `system` 渲染，挂载后再读 `next-themes` 的真实值，避免 hydration 不一致。
 */
export function useThemeCycle(): {
  current: ThemePreference
  next: ThemePreference
  Icon: LucideIcon
  cycle: () => void
} {
  const { theme, setTheme } = useTheme()
  const mounted = useSyncExternalStore(
    subscribeMounted,
    getMountedOnClient,
    getMountedOnServer,
  )

  const current = mounted ? normalizeTheme(theme) : 'system'
  const index = THEME_CYCLE.indexOf(current)
  const next = THEME_CYCLE[(index + 1) % THEME_CYCLE.length] ?? 'system'

  return {
    current,
    next,
    Icon: THEME_ICON[current],
    cycle: () => setTheme(next),
  }
}
