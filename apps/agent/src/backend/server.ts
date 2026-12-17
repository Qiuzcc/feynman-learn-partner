import { serve } from '@hono/node-server'
import { once } from 'node:events'
import { Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { cors } from 'hono/cors'
import { registerApiRoute } from '@mastra/core/server'
import { MastraServer } from '@mastra/hono'
import type { Mastra } from '@mastra/core/mastra'
import { createAuth, type AuthOptions } from '../identity-validation/auth'
import { resolveIdentity } from '../identity-validation/identity'
import type { BackendPools } from './storage'
import { createBackendStorage } from './storage'
import { createCredentials } from './credentials'
import { mountSettings } from './settings-routes'
import { mountDocuments } from './document-routes'
import { mountConversations } from './conversation-routes'
import { mountChat } from './chat-routes'
import { mountWorkflow } from './workflow-routes'
import { workflowFor } from './workflow'
import { knowledgeRuns } from '../db/schema'
import { notInArray } from 'drizzle-orm'
import type { ModelTestInput } from '../server/model-connection-tester'
import type { ModelTestResult } from '@feynman-learn-partner/contracts'

export type Owner = Readonly<{ userId: string; resourceId: string }>
export type BackendOptions = Omit<AuthOptions, 'db'> & {
  observabilityEnabled?: boolean
  listen?: {host: '127.0.0.1' | '0.0.0.0'; port: number}
  pools: BackendPools; encryptionKey: string
  modelTester?: (input: ModelTestInput) => Promise<ModelTestResult[]>
  webSearchTester?: (key: string) => Promise<void>
  runtimeFetch?: typeof fetch
}

function checkExpectedUser(headers: Headers, userId: string): void {
  if (headers.get('X-Expected-User-Id') !== userId) throw new HttpError(409, 'identity_changed')
}

export function createBackendApp(options: BackendOptions) {
  createCredentials(options.encryptionKey)
  const app = new Hono()
  const auth = createAuth({ ...options, db: options.pools.db })
  app.use('*', cors({ origin: options.origins, credentials: true }))
  app.use('*', async (c, next) => {
    const origin = c.req.header('origin')
    if (origin && !options.origins.includes(origin)) return c.body(null, 403)
    return next()
  })
  app.get('/readyz', async c => {
    let timer: NodeJS.Timeout | undefined
    try {
      const probe = { text: 'SELECT 1', query_timeout: 2000 }
      const healthy = await Promise.race([
        options.pools.appPool.query(probe).then(() => true),
        new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), 2000) }),
      ])
      return c.body(null, healthy ? 200 : 503)
    } catch {
      return c.body(null, 503)
    } finally {
      clearTimeout(timer)
    }
  })
  const allowed = new Set([
    'GET /auth/get-session', 'GET /auth/list-sessions',
    'POST /auth/sign-up/email', 'POST /auth/sign-in/email', 'POST /auth/sign-out',
    'POST /auth/revoke-session', 'POST /auth/revoke-other-sessions',
    'POST /auth/update-user', 'POST /auth/change-password', 'GET /identity',
  ])
  app.use('*', async (c, next) => {
    if (c.req.method === 'OPTIONS') return next()
    if (allowed.has(`${c.req.method} ${c.req.path}`) || c.req.path.startsWith('/settings') || c.req.path.startsWith('/knowledge-docs') || c.req.path.startsWith('/knowledge-workflow') || c.req.path === '/conversations' || c.req.path.startsWith('/conversations/') || c.req.path.startsWith('/chat/') || c.req.path.startsWith('/context/') || c.req.path.startsWith('/suggestions/')) return next()
    return c.body(null, 404)
  })
  const checkedOwners = new WeakMap<Headers, Owner>()
  const requireOwner = async (headers: Headers): Promise<Owner> => {
    const checked = checkedOwners.get(headers)
    if (checked) return checked
    let identity
    try { identity = await resolveIdentity(auth, headers) } catch { throw new HttpError(503, 'identity_unavailable') }
    if (!identity) throw new HttpError(401, 'authentication_required')
    return Object.freeze(identity)
  }
  const accountWrites = new Set(['/auth/update-user', '/auth/change-password', '/auth/sign-out'])
  app.use('*', async (c, next) => {
    const { path, method, raw } = c.req
    if (method === 'OPTIONS' || path === '/identity' || (path.startsWith('/auth/') && !accountWrites.has(path))) return next()
    try {
      const owner = await requireOwner(raw.headers)
      checkExpectedUser(raw.headers, owner.userId)
      // 路由沿用本次校验的主体，不再次解析会话。
      checkedOwners.set(raw.headers, owner)
    } catch (error) {
      if (error instanceof HttpError && error.status === 409) return c.json({ error: error.code }, 409)
      return c.body(null, error instanceof HttpError && error.status === 401 ? 401 : 503)
    }
    try { await next() } finally { checkedOwners.delete(raw.headers) }
  })
  mountSettings(app, requireOwner, { db: options.pools.db, credentials: createCredentials(options.encryptionKey), modelTester: options.modelTester, webSearchTester: options.webSearchTester })
  mountDocuments(app, requireOwner, options.pools.db)
  const apiRoutes = (['GET', 'POST'] as const).map(method =>
    registerApiRoute('/auth/*', { method, handler: c => auth.handler(c.req.raw) }),
  )
  apiRoutes.push(registerApiRoute('/identity', {
    method: 'GET',
    handler: async c => {
      try { return c.json(await requireOwner(c.req.raw.headers)) }
      catch (error) { return error instanceof HttpError ? c.body(null, error.status as ContentfulStatusCode) : c.body(null, 503) }
    },
  }))
  return { app, auth, requireOwner, apiRoutes }
}

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code) }
}

export async function startBackend(options: BackendOptions) {
  const { app, apiRoutes, requireOwner } = createBackendApp(options)
  const backend = await createBackendStorage(options.pools, apiRoutes, { observabilityEnabled: options.observabilityEnabled ?? true, credentials: createCredentials(options.encryptionKey), ...(options.runtimeFetch ? { fetchImpl: options.runtimeFetch } : {}) })
  if (!backend.runtime) throw new Error('Backend runtime unavailable')
  mountConversations(app, requireOwner, { db: options.pools.db, memory: backend.memory, execution: backend.execution, runtime: backend.runtime })
  mountChat(app, requireOwner, { db: options.pools.db, mastra: backend.mastra, memory: backend.memory, execution: backend.execution, runtime: backend.runtime })
  if (!backend.workflow) throw new Error('Knowledge workflow runtime is not configured')
  const workflowDeps = { db: options.pools.db, memory: backend.memory, execution: backend.execution, runtime: backend.runtime, workflow: backend.workflow, workflows: backend.workflows }
  mountWorkflow(app, requireOwner, workflowDeps)
  const pendingRuns = await options.pools.db.select({ id: knowledgeRuns.id, userId: knowledgeRuns.userId }).from(knowledgeRuns).where(notInArray(knowledgeRuns.status, ['completed', 'failed', 'cancelled']))
  const reconciliationRetries = new Map<string, string>()
  for (const run of pendingRuns) {
    try { await workflowFor({ userId: run.userId, resourceId: run.userId }, workflowDeps).reconcile(run.id) }
    catch (error) {
      if (!(error instanceof Error && 'status' in error && error.status === 409)) throw error
      reconciliationRetries.set(run.id, run.userId)
    }
  }
  let closing = false
  let reconciliationTimer: ReturnType<typeof setInterval> | undefined
  let reconciliationPending: Promise<void> | undefined
  const retryReconciliation = async () => {
    if (closing || reconciliationPending) return
    reconciliationPending = (async () => {
      for (const [runId, userId] of reconciliationRetries) {
        if (closing) return
        try {
          await workflowFor({ userId, resourceId: userId }, workflowDeps).reconcile(runId)
          reconciliationRetries.delete(runId)
        } catch (error) {
          if (!(error instanceof Error && 'status' in error && error.status === 409)) {
            console.error('Knowledge workflow reconciliation failed', { runId, error: error instanceof Error ? error.name : 'UnknownError' })
          }
        }
      }
      if (!reconciliationRetries.size && reconciliationTimer) {
        clearInterval(reconciliationTimer)
        reconciliationTimer = undefined
      }
    })().finally(() => { reconciliationPending = undefined })
  }
  if (reconciliationRetries.size) {
    reconciliationTimer = setInterval(() => { void retryReconciliation() }, 1000)
    reconciliationTimer.unref()
  }
  const routes = new Hono()
  await new MastraServer({ app: routes, mastra: backend.mastra }).init()
  app.all('*', c => routes.fetch(c.req.raw))
  const server = serve({ fetch: app.fetch, hostname: options.listen?.host ?? '127.0.0.1', port: options.listen?.port ?? Number(new URL(options.baseURL).port) })
  await once(server, 'listening')
  return { url: options.baseURL, mastra: backend.mastra, memory: backend.memory, execution: backend.execution, store: backend.store, workflows: backend.workflows, workflow: backend.workflow, runtime: backend.runtime, close: async () => {
    closing = true
    if (reconciliationTimer) clearInterval(reconciliationTimer)
    try { await backend.execution.shutdown() } finally {
      await reconciliationPending
      try { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())) } finally { await backend.close() }
    }
  } }
}
