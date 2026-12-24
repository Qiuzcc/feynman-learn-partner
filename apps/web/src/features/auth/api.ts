import { publicClient, readJson } from '@/lib/http/rpc'
import { MASTRA_URL } from '@/lib/config'
import { request } from '@/lib/http/request'
import type { Scope } from '@/lib/workspace'
import { workspaceFetch } from '@/lib/http/workspace-fetch'

import { readPublicStatus } from '@/lib/http/public-services'
export type Account = {
  kind: Scope['kind']
  id: string
  name: string
  email: string
}

export async function readSession(
  signal: AbortSignal,
): Promise<Account | null> {
  const session = await request<{
    user: Account & { isAnonymous?: boolean }
  } | null>('/auth/get-session', {
    signal,
    cache: 'no-store',
  })
  if (session === null) return null
  const user = session?.user
  if (
    !user?.id ||
    typeof user.id !== 'string' ||
    typeof user.name !== 'string' ||
    typeof user.email !== 'string'
  ) {
    throw new Error('Invalid session')
  }
  return {
    kind: user.isAnonymous === true ? 'anonymous' : 'member',
    id: user.id,
    name: user.name,
    email: user.email,
  }
}

export class ExpiredGuest extends Error {
  constructor(readonly userId: string) {
    super('Expired anonymous workspace')
  }
}

export async function readAccount(
  signal: AbortSignal,
  onSessionUser?: (id: string) => void,
): Promise<Account | null> {
  const account = await readSession(signal)
  if (!account) return null
  signal.throwIfAborted()
  onSessionUser?.(account.id)
  const response = await publicClient(MASTRA_URL).identity.$get(
    {},
    { init: { signal } },
  )
  if (response.status === 401 && account.kind === 'anonymous')
    throw new ExpiredGuest(account.id)
  const owner = await readJson(response, signal)
  if (owner?.userId !== account.id) throw new Error('Identity mismatch')
  if (owner.kind !== account.kind) {
    if (
      owner.kind !== undefined ||
      account.kind === 'anonymous' ||
      (await readPublicStatus(signal)) !== null
    )
      throw Error('Identity mismatch')
  }
  return account
}

export async function signIn(
  email: string,
  password: string,
  signal: AbortSignal,
  scope?: Scope,
): Promise<void> {
  await request(
    '/auth/sign-in/email',
    {
      method: 'POST',
      signal,
      body: JSON.stringify({ email, password }),
    },
    scope ? workspaceFetch({ ...scope, onInvalid: undefined }) : fetch,
  )
}

export async function registrationOpen(signal: AbortSignal): Promise<boolean> {
  const status = await readJson(
    await publicClient(MASTRA_URL).auth['registration-status'].$get(
      {},
      { init: { signal } },
    ),
    signal,
  )
  if (typeof status?.open !== 'boolean')
    throw new Error('Invalid registration status')
  return status.open
}

export async function signUp(
  name: string,
  email: string,
  password: string,
  signal: AbortSignal,
  scope?: Scope,
): Promise<void> {
  await request(
    '/auth/sign-up/email',
    {
      method: 'POST',
      signal,
      body: JSON.stringify({ name, email, password }),
    },
    scope ? workspaceFetch({ ...scope, onInvalid: undefined }) : fetch,
  )
}

export async function updateName(scope: Scope, name: string): Promise<void> {
  await request(
    '/auth/update-user',
    { method: 'POST', body: JSON.stringify({ name }) },
    workspaceFetch(scope),
  )
}

export async function changePassword(
  scope: Scope,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  await request(
    '/auth/change-password',
    {
      method: 'POST',
      body: JSON.stringify({
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      }),
    },
    workspaceFetch(scope),
  )
}

export async function postSignOut(
  userId: string,
  signal: AbortSignal,
): Promise<void> {
  const send = workspaceFetch({
    origin: MASTRA_URL,
    userId,
    kind: 'member',
    epoch: 0,
    signal,
  })
  await request('/auth/sign-out', { method: 'POST', body: '{}' }, send)
}
