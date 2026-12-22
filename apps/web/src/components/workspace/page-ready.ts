import { createContext, useContext, useEffect } from 'react'

export const PageReadyContext = createContext<(() => void) | null>(null)

export function usePageReady(ready: boolean) {
  const report = useContext(PageReadyContext)
  useEffect(() => {
    if (!ready || !report) return
    const frame = requestAnimationFrame(report)
    return () => cancelAnimationFrame(frame)
  }, [ready, report])
}
