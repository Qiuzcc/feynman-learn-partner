import { createContext, useContext } from 'react'

export type AuthIntent = 'account' | 'draft' | 'login' | { path: string }
export const AuthContext = createContext<{
  openAuth: (intent: AuthIntent) => void
  beginGuest?: (intent: import('./guest-intent').GuestIntent) => void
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
