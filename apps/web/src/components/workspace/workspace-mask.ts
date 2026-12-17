import { createContext, useContext } from 'react'

// Portals escape the workspace DOM, but inherit its React context.
export const WorkspaceMask = createContext(false)

export function useWorkspaceMasked() {
  return useContext(WorkspaceMask)
}
