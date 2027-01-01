import { useCallback, useState } from 'react'
import type { SettingsView } from './api'

export function useSettingsDraft(initial?: SettingsView) {
  const [baseline, setBaseline] = useState(initial)
  return {
    baseline,
    begin: (view: SettingsView | undefined) =>
      setBaseline(current => current ?? view),
    reset: useCallback(() => setBaseline(undefined), []),
  }
}
