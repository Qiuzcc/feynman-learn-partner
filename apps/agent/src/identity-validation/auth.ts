import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { user, session, account, verification } from '../db/schema'
import type { createDatabasePools } from '../db/pools'

export type Pools = ReturnType<typeof createDatabasePools>
export type AuthOptions = { db: Pools['db']; baseURL: string; origins: string[]; secret: string; registrationOpen?: boolean }
export function createAuth(options: AuthOptions) {
  if (!options.secret.trim()) throw new Error('Missing authentication secret')
  return betterAuth({baseURL:options.baseURL,basePath:'/auth',trustedOrigins:options.origins,secret:options.secret,
    database:drizzleAdapter(options.db,{provider:'pg',schema:{user,session,account,verification}}),
    session:{cookieCache:{enabled:false}},logger:{disabled:true},
    emailAndPassword:{enabled:true,disableSignUp:!options.registrationOpen},
    advanced:{defaultCookieAttributes:{sameSite:'none',secure:true,httpOnly:true}},
  })
}
export type Auth = ReturnType<typeof createAuth>
