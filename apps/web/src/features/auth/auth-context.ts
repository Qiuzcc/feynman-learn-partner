import { createContext, useContext } from 'react'

export const AuthContext = createContext<{
  openAuth: () => void
  registerDrain?: (fn: () => Promise<void>) => () => void
} | null>(null)

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('Missing AuthContext')
  return value
}
