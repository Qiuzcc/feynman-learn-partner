import { retireGuest } from '../services/guest/workspaces'
import { eq, and } from 'drizzle-orm'
import { anonymous } from 'better-auth/plugins/anonymous'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { betterAuth } from 'better-auth'
import { getCookies } from 'better-auth/cookies'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { user, session, account, verification } from '../db/schema'
import type { createDatabasePools } from '../db/pools'

type Pools = ReturnType<typeof createDatabasePools>
export type AuthOptions = {
  db: Pick<
    Pools['db'],
    'select' | 'insert' | 'update' | 'delete' | 'transaction'
  >
  baseURL: string
  origins: string[]
  secret: string
  registrationOpen?: boolean
  cookiePrefix?: 'feynman-dev'
}
export function createAuth(options: AuthOptions) {
  if (!options.secret.trim()) throw new Error('Missing authentication secret')
  const auth = betterAuth({
    plugins: [
      anonymous({
        disableDeleteAnonymousUser: true,
        async onLinkAccount({ anonymousUser, newUser, ctx }) {
          const oldId = anonymousUser.user.id
          if (oldId === newUser.user.id) return
          try {
            await options.db.transaction(async tx => {
              const [member] = await tx
                .select()
                .from(user)
                .where(
                  and(
                    eq(user.id, newUser.user.id),
                    eq(user.isAnonymous, false),
                  ),
                )
              if (!member) throw Error('Member required')
              await retireGuest(tx, oldId)
            })
          } catch {
            if (
              'responseHeaders' in ctx.context &&
              ctx.context.responseHeaders instanceof Headers
            )
              ctx.context.responseHeaders.delete('set-cookie')
            await options.db
              .delete(session)
              .where(
                and(
                  eq(session.id, newUser.session.id),
                  eq(session.userId, newUser.user.id),
                ),
              )
            throw new APIError('SERVICE_UNAVAILABLE')
          }
        },
      }),
    ],
    baseURL: options.baseURL,
    basePath: '/auth',
    trustedOrigins: options.origins,
    secret: options.secret,
    database: drizzleAdapter(options.db, {
      provider: 'pg',
      transaction: true,
      schema: { user, session, account, verification },
    }),
    session: { cookieCache: { enabled: false } },
    logger: { disabled: true },
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      disableSignUp: options.registrationOpen === false,
    },
    hooks: {
      before: createAuthMiddleware(async ctx => {
        if (ctx.body && Object.hasOwn(ctx.body, 'isAnonymous'))
          throw new APIError('BAD_REQUEST')
        if (
          ctx.path === '/update-user' &&
          (typeof ctx.body?.name !== 'string' ||
            !ctx.body.name.trim() ||
            Object.keys(ctx.body).length !== 1)
        )
          throw new APIError('BAD_REQUEST')
        if (ctx.path === '/change-password')
          return {
            context: { body: { ...ctx.body, revokeOtherSessions: true } },
          }
      }),
    },
    advanced: {
      ...(options.cookiePrefix && { cookiePrefix: options.cookiePrefix }),
      defaultCookieAttributes: {
        sameSite: 'none',
        secure: true,
        httpOnly: true,
      },
    },
  })
  return Object.assign(auth, { ownerDb: options.db })
}
export type Auth = ReturnType<typeof createAuth>

export function sessionCookieName(auth: Auth): string {
  return getCookies(auth.options).sessionToken.name
}
