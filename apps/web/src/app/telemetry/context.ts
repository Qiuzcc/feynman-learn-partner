import { createContext, useContext, useSyncExternalStore } from 'react'
import type { ClientRuntime } from './runtime'
export const RuntimeContext = createContext<ClientRuntime | undefined>(
  undefined,
)
export const preference = 'diagnostics.v1'
const off = () => false
const noop = () => () => {}
export function useConsent() {
  const runtime = useContext(RuntimeContext)
  const available = useSyncExternalStore(
    runtime?.subscribe ?? noop,
    runtime?.available ?? off,
  )
  const allowed = useSyncExternalStore(
    runtime?.subscribe ?? noop,
    runtime?.allowed ?? off,
  )
  return {
    available,
    allowed,
    setAllowed(value: boolean) {
      if (!available) return
      if (!value) runtime?.setAllowed(false)
      try {
        localStorage.setItem(preference, String(value))
        runtime?.setAllowed(value)
      } catch {
        runtime?.setAllowed(false)
        try {
          localStorage.removeItem(preference)
        } catch {
          /* storage denied */
        }
      }
    },
  }
}
