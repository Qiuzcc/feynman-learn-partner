import { createContext } from 'react'

export const DiagramScrollContext = createContext<
  { scrolling: boolean; overscanPx: number } | undefined
>(undefined)
