import { resolveServiceOrigin } from './service-origin.mjs'

export { resolveServiceOrigin }

export type Scope = Readonly<{
  origin: string
  kind: 'anonymous' | 'member'
  userId: string
  epoch: number
  signal: AbortSignal
  onInvalid?: () => void
}>
