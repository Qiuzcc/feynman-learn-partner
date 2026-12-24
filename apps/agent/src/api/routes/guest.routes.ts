import { noopTelemetry, type Telemetry } from '../../observability/telemetry'
import { classifyPublicIssue } from '../../observability/public-issue'
import { requestContext } from '../http-telemetry'
import { isIP } from 'node:net'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { and, eq, sql } from 'drizzle-orm'
import type { Auth } from '../../auth/auth'
import { ownerById } from '../../auth/identity'
import type { PublicServices } from '../../config/public-services'
import {
  user,
  publicUsageDaily,
  modelEntries,
  userSettings,
} from '../../db/schema'
import { activateGuest, type Db } from '../../services/guest/workspaces'
import { checkRate, limits } from '../../services/guest/limits'
import { PublicServiceError } from '../../services/guest/errors'
import { createUsage } from '../../services/guest/usage'
import { SPEECH_PROVIDER_PRESETS } from '../../services/settings/speech-provider-presets'
import { commonResponses, json, body } from '../openapi'
const identity = z.strictObject({
  userId: z.string(),
  kind: z.literal('anonymous'),
})
const status = z.strictObject({
  model: z.strictObject({
    available: z.boolean(),
    displayName: z.string().nullable(),
    modelEntryId: z.string().optional(),
    structuredOutput: z.boolean(),
  }),
  search: z.strictObject({ available: z.boolean() }),
  speech: z.strictObject({
    available: z.boolean(),
    displayName: z.string().nullable(),
  }),
})
const tags = ['服务与身份']
const read = createRoute({
  method: 'get',
  path: '/public-services/status',
  operationId: 'readPublicServiceStatus',
  summary: '查询公共体验能力',
  request: { query: z.object({ intent: z.literal('chat').optional() }) },
  tags,
  responses: {
    ...commonResponses,
    200: json(status, '只读能力', {
      model: { available: false, displayName: null, structuredOutput: false },
      search: { available: false },
      speech: { available: false, displayName: null },
    }),
  },
})
const create = createRoute({
  method: 'post',
  path: '/guest-sessions',
  operationId: 'createGuestSession',
  summary: '建立或复用游客工作区',
  tags,
  request: {
    body: body(
      z.strictObject({
        intent: z.enum(['chat', 'knowledge', 'retellings']).optional(),
      }),
    ),
  },
  responses: {
    ...commonResponses,
    200: json(identity, '复用', { userId: 'example', kind: 'anonymous' }),
    201: json(identity, '创建', { userId: 'example', kind: 'anonymous' }),
  },
})
type GuestRouteDeps = {
  telemetry?: Telemetry
  auth: Auth
  db: Db
  config: PublicServices
  origins: string[]
}
export function guestRoutes({
  telemetry = noopTelemetry,
  auth,
  db,
  config,
  origins,
}: GuestRouteDeps) {
  const usage = createUsage(db, config)
  const app = new OpenAPIHono({
    defaultHook: (result, c) => {
      if (!result.success) return c.json({ error: 'Invalid request' }, 400)
    },
  })
  const actors = new WeakMap<Headers, 'member' | 'anonymous'>()
  app.use('*', async (c, next) => {
    if (!(
      (c.req.method === 'GET' && c.req.path === '/public-services/status') ||
      (c.req.method === 'POST' && c.req.path === '/guest-sessions')
    ))
      return next()
    const ctx = { ...requestContext(c.req.raw) }
    const handle = telemetry.beginOperation(
      c.req.method === 'POST' ? 'guest.create' : 'guest.status',
      ctx,
    )
    await next()
    const actor = actors.get(c.req.raw.headers)
    if (actor) ctx.actor = actor
    const issue =
      c.error instanceof PublicServiceError
        ? classifyPublicIssue(c.error.payload())
        : null
    if (issue) handle.issue(issue)
    handle.finish(
      issue ??
        (c.res.status >= 500
          ? { outcome: 'failed' }
          : c.res.status === 409
            ? { outcome: 'rejected', code: 'identity_changed' }
            : c.res.status >= 400
              ? { outcome: 'rejected' }
              : { outcome: 'succeeded' }),
    )
  })
  app.onError((e, c) => {
    if (e instanceof PublicServiceError)
      return c.json(e.payload(), e.status as 403 | 429 | 503)
    return c.json({ error: 'service_unavailable' }, 503)
  })
  async function current(headers: Headers) {
    const session = await auth.api.getSession({ headers })
    const owner = session ? await ownerById(db, session.user.id) : null
    if (owner) actors.set(headers, owner.kind)
    return owner
  }
  app.post('/guest-sessions', async (c, next) => {
    if (c.req.method !== 'POST') return next()
    if (!origins.includes(c.req.header('origin') ?? ''))
      return c.body(null, 403)
    if (!/^application\/json(?:;|$)/i.test(c.req.header('content-type') ?? ''))
      return c.body(null, 400)
    await next()
  })
  return app
    .openapi(read, async c => {
      c.header('Cache-Control', 'no-store')
      const owner = await current(c.req.raw.headers)
      const expected = c.req.header('X-Expected-User-Id')
      if (owner?.kind === 'member' || expected !== owner?.userId)
        return c.json({ error: 'identity_changed' }, 409)
      // 兼容旧客户端首页发送时的模型预检。普通展示和工作区创建不依赖模型或额度。
      if (!owner && c.req.valid('query').intent === 'chat') {
        if (!config.model) throw new PublicServiceError('model')
        const [global] = await db
          .select()
          .from(publicUsageDaily)
          .where(
            and(
              eq(publicUsageDaily.service, 'model'),
              eq(publicUsageDaily.scope, 'global'),
              eq(publicUsageDaily.subject, '*'),
              eq(
                publicUsageDaily.day,
                sql`(now() at time zone 'Asia/Shanghai')::date`,
              ),
            ),
          )
        if (
          (global ? global.used + global.reserved : 0) >=
          config.limits.model.global
        )
          throw new PublicServiceError(
            'model',
            'public_quota_exhausted',
            'global',
          )
      }
      const { model, search, speech } = config
      const available = async (service: 'model' | 'search' | 'speech') =>
        !!config[service] && (!owner || (await usage.available(owner, service)))
      let modelEntryId: string | undefined
      if (model && owner) {
        const [binding] = await db
          .select({ id: modelEntries.id })
          .from(userSettings)
          .innerJoin(
            modelEntries,
            eq(modelEntries.id, userSettings.defaultModelEntryId),
          )
          .where(
            and(
              eq(userSettings.userId, owner.userId),
              eq(modelEntries.userId, owner.userId),
              eq(modelEntries.providerId, model.provider),
              eq(modelEntries.baseUrl, model.baseUrl),
              eq(modelEntries.modelId, model.entry.id),
            ),
          )
        modelEntryId = binding?.id
      }
      return c.json(
        status.parse({
          model: {
            available: await available('model'),
            displayName: model?.entry.displayName ?? null,
            structuredOutput: !!model && model.entry.structuredOutput !== false,
            ...(modelEntryId && { modelEntryId }),
          },
          search: { available: await available('search') },
          speech: {
            available: await available('speech'),
            displayName: speech
              ? SPEECH_PROVIDER_PRESETS[speech.provider].displayName
              : null,
          },
        }),
        200,
      )
    })
    .openapi(create, async c => {
      const owner = await current(c.req.raw.headers)
      const expected = c.req.header('X-Expected-User-Id')
      if (owner?.kind === 'member' || (expected && expected !== owner?.userId))
        return c.json({ error: 'identity_changed' }, 409)
      if (owner)
        return c.json(
          identity.parse({ userId: owner.userId, kind: owner.kind }),
          200,
        )
      const remote = (
        c.env as
          { incoming?: { socket?: { remoteAddress?: string } } } | undefined
      )?.incoming?.socket?.remoteAddress
      const forwarded = config.trustedCaddy
        ? c.req.header('X-Guest-Client-IP')
        : undefined
      const ip = forwarded && isIP(forwarded) ? forwarded : remote
      checkRate('create:' + (ip ?? 'local'), limits.creation, 60000)
      const result = await auth.api.signInAnonymous({
        asResponse: true,
        headers: new Headers({ origin: c.req.header('origin')! }),
      })
      if (!result.ok) return c.body(null, 503)
      const {
        user: { id },
      } = z
        .object({ user: z.object({ id: z.string() }) })
        .parse(await result.json())
      try {
        await db.transaction(tx => activateGuest(tx, id))
      } catch (error) {
        await db
          .delete(user)
          .where(and(eq(user.id, id), eq(user.isAnonymous, true)))
        throw error
      }
      for (const cookie of result.headers.getSetCookie())
        c.header('Set-Cookie', cookie, { append: true })
      return c.json(identity.parse({ userId: id, kind: 'anonymous' }), 201)
    })
}
