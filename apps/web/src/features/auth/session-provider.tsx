import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { Session } from './session'

const SessionContext = createContext<Session | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session] = useState(() => new Session())
  useEffect(() => session.mount(), [session])
  return (
    <SessionContext.Provider value={session}>
      {children}
    </SessionContext.Provider>
  )
}

export function useSession() {
  const session = useContext(SessionContext)
  if (!session) throw new Error('Missing SessionProvider')
  const state = useSyncExternalStore(session.subscribe, () => session.state)
  return {
    state,
    withIdentityChange: session.withIdentityChange,
    verify: session.notifyAndVerify,
    ensureAnonymous: session.ensureAnonymous,
    resetGuestEntry: session.resetGuestEntry,
    signOut: session.signOut,
    isCurrent: session.isCurrent,
  }
}
