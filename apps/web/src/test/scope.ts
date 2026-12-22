import type { Scope } from '@/lib/workspace'

export const testScope: Scope = {
  origin: location.origin,
  userId: 'test',
  kind: 'member',
  epoch: 1,
  signal: new AbortController().signal,
}
