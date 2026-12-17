import type { Auth } from './auth'

export async function resolveIdentity(auth: Auth, headers: Headers) {
  const session = await auth.api.getSession({ headers })
  if (!session) return null
  const userId = session.user.id
  return { userId, resourceId: userId }
}

export type Owner = Readonly<{ userId: string; resourceId: string }>
