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

export function SessionProvider({
  children,
  onSignOutTarget,
}: {
  children: ReactNode
  onSignOutTarget?: ConstructorParameters<typeof Session>[0]
}) {
  const [session] = useState(() => new Session(onSignOutTarget))
  useEffect(session.mount, [session])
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
    verify: session.notifyAndVerify,
    signOut: session.signOut,
    isCurrent: session.isCurrent,
  }
}
