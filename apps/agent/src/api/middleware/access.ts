import { retireGuest, touchGuest } from '../../services/guest/workspaces'
import { limits, checkRate } from '../../services/guest/limits'
import { PublicServiceError } from '../../services/guest/errors'
import type { Hono, Context } from 'hono'
import type { Auth } from '../../auth/auth'
import { ownerById, resolveIdentity, type Owner } from '../../auth/identity'

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code)
  }
}

function checkExpectedUser(headers: Headers, userId: string): void {
  if (headers.get('X-Expected-User-Id') !== userId)
    throw new HttpError(409, 'identity_changed')
}

function streamUpgrade({ req, env }: Context) {
  return (
    req.method === 'GET' &&
    req.header('upgrade')?.toLowerCase() === 'websocket' &&
    // Hono 已解码路由，校验实际升级的原始路径，拒绝查询串和路径别名。
    env?.wss &&
    env.incoming?.url === req.path &&
    /^\/retellings\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\/stream$/.test(
      req.path,
    )
  )
}

export function mountAccessControl(app: Hono, auth: Auth) {
  const allowed = new Set([
    'GET /auth/get-session',
    'GET /auth/list-sessions',
    'POST /auth/sign-up/email',
    'POST /auth/sign-in/email',
    'POST /auth/sign-out',
    'POST /auth/revoke-session',
    'POST /auth/revoke-other-sessions',
    'POST /auth/update-user',
    'POST /auth/change-password',
    'GET /identity',
    'POST /retellings',
    'GET /retellings/overview',
    'GET /retellings/history',
  ])
  app.use('*', async (c, next) => {
    if (c.req.header('upgrade')) {
      if (!streamUpgrade(c)) return c.body(null, 404)
      if (!c.req.header('origin')) return c.body(null, 403)
      if (!c.req.header('cookie')) return c.body(null, 401)
      return next()
    }
    if (c.req.method === 'OPTIONS') return next()
    if (
      allowed.has(`${c.req.method} ${c.req.path}`) ||
      ((c.req.method === 'GET' || c.req.method === 'PATCH') &&
        /^\/retellings\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(
          c.req.path,
        )) ||
      (c.req.method === 'POST' &&
        /^\/retellings\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\/(?:reports|finish)$/.test(
          c.req.path,
        )) ||
      c.req.path.startsWith('/settings') ||
      c.req.path.startsWith('/knowledge-docs') ||
      c.req.path.startsWith('/knowledge-workflow') ||
      c.req.path === '/conversations' ||
      c.req.path.startsWith('/conversations/') ||
      c.req.path.startsWith('/chat/') ||
      c.req.path.startsWith('/context/') ||
      c.req.path.startsWith('/suggestions/')
    )
      return next()
    return c.body(null, 404)
  })
  const checkedOwners = new WeakMap<Headers, Owner>()
  const requireOwner = async (headers: Headers): Promise<Owner> => {
    const checked = checkedOwners.get(headers)
    if (checked) return checked
    let identity
    try {
      identity = await resolveIdentity(auth, headers)
    } catch {
      throw new HttpError(503, 'identity_unavailable')
    }
    if (!identity) throw new HttpError(401, 'authentication_required')
    return Object.freeze(identity)
  }
  const accountWrites = new Set([
    '/auth/update-user',
    '/auth/change-password',
    '/auth/sign-out',
  ])
  app.use('*', async (c, next) => {
    const { path, method, raw } = c.req
    if (
      method === 'OPTIONS' ||
      path === '/identity' ||
      path === '/auth/get-session'
    )
      return next()
    if (path.startsWith('/auth/') && !accountWrites.has(path)) {
      const login =
        path === '/auth/sign-in/email' || path === '/auth/sign-up/email'
      let current
      try {
        current = await auth.api.getSession({ headers: raw.headers })
      } catch {
        return c.body(null, 503)
      }
      if (
        login &&
        (current?.user.isAnonymous || raw.headers.has('X-Expected-User-Id'))
      ) {
        if (
          !current?.user.isAnonymous ||
          raw.headers.get('X-Expected-User-Id') !== current.user.id
        )
          return c.json({ error: 'identity_changed' }, 409)
        try {
          await requireOwner(raw.headers)
        } catch {
          return c.body(null, 401)
        }
      } else if (current?.user.isAnonymous) return c.body(null, 403)
      await next()
      if (login && current?.user.isAnonymous && !c.res.ok)
        c.res.headers.delete('set-cookie')
      return
    }
    let anonymous: string | undefined
    try {
      const owner = await requireOwner(raw.headers)
      if (owner.kind === 'anonymous') {
        anonymous = owner.userId
        if (
          path !== '/auth/sign-out' &&
          !/^\/(conversations|chat|context|knowledge-workflow|knowledge-docs|retellings)(\/|$)/.test(
            path,
          )
        )
          return c.body(null, 403)
        if (method !== 'GET')
          checkRate('write:' + anonymous, limits.writes, 60000)
      }
      // 浏览器 WebSocket 无法设置业务请求头，仅此升级路径在首帧校验账户。
      if (!streamUpgrade(c)) checkExpectedUser(raw.headers, owner.userId)
      if (anonymous && method !== 'GET' && path !== '/auth/sign-out')
        await touchGuest(auth.ownerDb, anonymous)
      // 路由沿用本次校验的主体，不再次解析会话。
      checkedOwners.set(raw.headers, owner)
    } catch (error) {
      // 工作区可能早于认证 Cookie 失效。只准注销本人，不授予工作区权限。
      if (
        path === '/auth/sign-out' &&
        error instanceof HttpError &&
        error.status === 401
      ) {
        try {
          const current = await auth.api.getSession({ headers: raw.headers })
          if (
            current?.user.isAnonymous &&
            raw.headers.get('X-Expected-User-Id') === current.user.id &&
            !(await ownerById(auth.ownerDb, current.user.id))
          ) {
            return next()
          }
        } catch {
          return c.body(null, 503)
        }
      }
      if (error instanceof PublicServiceError)
        return c.json(error.payload(), 429)
      if (error instanceof HttpError && error.status === 409)
        return c.json({ error: error.code }, 409)
      return c.body(
        null,
        error instanceof HttpError && error.status === 401 ? 401 : 503,
      )
    }
    try {
      await next()
      if (anonymous && path === '/auth/sign-out' && c.res.ok)
        await auth.ownerDb.transaction(tx => retireGuest(tx, anonymous!))
      if (anonymous && !c.res.ok && path.startsWith('/auth/'))
        c.res.headers.delete('set-cookie')
    } finally {
      checkedOwners.delete(raw.headers)
    }
  })
  return requireOwner
}
