import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
  type RefCallback,
} from 'react'

export type ChatRuntimeViewTarget = {
  runtimeKey: string
  element: HTMLDivElement
}

type ChatRuntimeViewContextValue = {
  target: ChatRuntimeViewTarget | null
  mountedTarget: ChatRuntimeViewTarget | null
  markMounted: (runtimeKey: string, element: HTMLDivElement) => () => void
  registerTarget: (target: ChatRuntimeViewTarget | null) => void
}

const ChatRuntimeViewContext =
  createContext<ChatRuntimeViewContextValue | null>(null)

export function ChatRuntimeViewProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<ChatRuntimeViewTarget | null>(null)
  const registerTarget = useCallback(
    (nextTarget: ChatRuntimeViewTarget | null) => setTarget(nextTarget),
    [],
  )
  const [mountedTarget, setMounted] = useState<ChatRuntimeViewTarget | null>(
    null,
  )
  const markMounted = useCallback(
    (runtimeKey: string, element: HTMLDivElement) => {
      const mounted = { runtimeKey, element }
      setMounted(mounted)
      return () => setMounted(old => (old === mounted ? null : old))
    },
    [],
  )
  const value = useMemo(
    () => ({ target, registerTarget, markMounted, mountedTarget }),
    [registerTarget, target, markMounted, mountedTarget],
  )
  return (
    <ChatRuntimeViewContext.Provider value={value}>
      {children}
    </ChatRuntimeViewContext.Provider>
  )
}

export function useChatRuntimeViewTarget() {
  const value = useContext(ChatRuntimeViewContext)
  if (!value) throw new Error('ChatRuntimeViewProvider is missing')
  return value
}

export function useChatRuntimeViewRef(runtimeKey: string | null) {
  const { registerTarget } = useChatRuntimeViewTarget()
  return useCallback<RefCallback<HTMLDivElement>>(
    element => {
      registerTarget(element && runtimeKey ? { element, runtimeKey } : null)
    },
    [registerTarget, runtimeKey],
  )
}
