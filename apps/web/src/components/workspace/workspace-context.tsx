import { createContext, useContext, useMemo, type ReactNode } from 'react'

export type WorkspaceLayoutValue = {
  sidebarCollapsed: boolean
  onToggleSidebar: () => void
}

const WorkspaceLayoutContext = createContext<WorkspaceLayoutValue | null>(null)

export function WorkspaceLayoutProvider({
  sidebarCollapsed,
  onToggleSidebar,
  children,
}: WorkspaceLayoutValue & { children: ReactNode }) {
  const value = useMemo(
    () => ({ sidebarCollapsed, onToggleSidebar }),
    [sidebarCollapsed, onToggleSidebar],
  )
  return (
    <WorkspaceLayoutContext.Provider value={value}>
      {children}
    </WorkspaceLayoutContext.Provider>
  )
}

export function useWorkspaceLayout(): WorkspaceLayoutValue {
  const value = useContext(WorkspaceLayoutContext)
  if (value === null) {
    throw new Error('useWorkspaceLayout 必须在 WorkspaceLayoutProvider 内使用')
  }
  return value
}
