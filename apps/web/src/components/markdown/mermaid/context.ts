import { createContext } from 'react'
import type { createDiagramRuntime } from './runtime'
export const DiagramContext = createContext<ReturnType<
  typeof createDiagramRuntime
> | null>(null)
