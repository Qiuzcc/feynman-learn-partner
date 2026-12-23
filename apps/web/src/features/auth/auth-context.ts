import { createContext, useContext } from 'react'
import type { GuestEntryProblem, GuestIntent } from './guest-intent'

export type AuthIntent = 'account' | 'draft' | 'login' | { path: string }
export const AuthContext = createContext<{
  openAuth: (intent: AuthIntent) => void
  beginGuest?: (intent: GuestIntent) => void
  guestProblem?: (GuestEntryProblem & { dismiss: () => void }) | null
  autoSend?: boolean
  starting?: boolean
  registerDrain?: (fn: () => Promise<void>) => () => void
  draft: string
  setDraft: (text: string) => void
  takeGuestDraft: () => string | null
} | null>(null)

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('Missing AuthContext')
  return value
}
