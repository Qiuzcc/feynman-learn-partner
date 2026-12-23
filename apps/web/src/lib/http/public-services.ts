import { MASTRA_URL } from '@/lib/config'
import { publicClient, workspaceClient, readJson } from './rpc'
import type { Scope } from '../workspace'
import type { PublicStatus } from './rpc-types'

export async function readPublicStatus(
  signal: AbortSignal,
  scope?: Scope,
  query: { intent?: 'chat' } = {},
): Promise<PublicStatus | null> {
  const client = scope ? workspaceClient(scope) : publicClient(MASTRA_URL)
  const res = await client['public-services'].status.$get(
    { query },
    { init: { signal } },
  )
  if ((res as Response).status === 404) return null
  const status = await readJson(res, signal)
  scope?.signal.throwIfAborted()
  return status
}
export async function startGuest(
  intent: 'chat' | 'knowledge' | 'retellings',
  signal: AbortSignal,
) {
  const res = await publicClient(MASTRA_URL)['guest-sessions'].$post(
    { json: { intent } },
    { init: { signal } },
  )
  if ((res as Response).status === 404) return null
  const result = await readJson(res, signal)
  if (result.kind !== 'anonymous' || !result.userId)
    throw Error('Invalid guest')
  return result.userId
}
