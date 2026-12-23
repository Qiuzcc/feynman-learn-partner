import { createDocumentObserver } from '../observability/document-operation'
import { httpTelemetry } from './http-telemetry'
import { noopTelemetry } from '../observability/telemetry'
import { guestRoutes } from './routes/guest.routes'
import { readPublicServices } from '../config/public-services'
import { guestStorage } from '../mastra/storage/guest-cleanup'
import { createGuestCleanup } from '../services/guest/cleanup'
import { ownerById } from '../auth/identity'
import { serve } from '@hono/node-server'
import { once } from 'node:events'
import { Hono } from 'hono'
import { OpenAPIHono } from '@hono/zod-openapi'
import { publicRoutes, identityRoutes } from './routes/system.routes'
import { cors } from 'hono/cors'
import { registerApiRoute } from '@mastra/core/server'
import { MastraServer } from '@mastra/hono'
import { createAuth, sessionCookieName, type AuthOptions } from '../auth/auth'
import { mountAccessControl } from './middleware/access'
import type { BackendPools } from '../db/pools'
import { createBackendStorage } from '../runtime/mastra'
import { createCredentials } from '../services/settings/credentials'
import { createSpeechResolver } from '../services/settings/speech'
import { openSpeech } from '../services/speech'
import { mountRetellingStream } from './routes/retelling-stream'
import { mountSettings } from './routes/settings'
import { mountRetellingReports, mountRetellings } from './routes/retellings'
import { createWriteProgress } from '../services/retelling/progress'
import { mountDocuments } from './routes/documents'
import { mountConversations } from './routes/conversations'
import { mountChat } from './routes/chat'
import { mountWorkflow } from './routes/workflows'
import { workflowFor } from '../services/document/workflow'
import { knowledgeRuns } from '../db/schema'
import { notInArray } from 'drizzle-orm'
import type { ModelTestInput } from '../services/settings/model-connection-tester'
import type { ModelTestResult } from '../schemas/settings'

export type BackendOptions = Omit<AuthOptions, 'db'> & {
  telemetry?: import('../observability/telemetry').Telemetry
  mountApiDocs?: (app: OpenAPIHono<{}>, baseURL: string) => void
  observabilityEnabled?: boolean
  listen?: { host: '127.0.0.1' | '0.0.0.0'; port: number }
  pools: BackendPools
  encryptionKey: string
  modelTester?: (input: ModelTestInput) => Promise<ModelTestResult[]>
  webSearchTester?: (key: string) => Promise<void>
  openSpeech?: typeof openSpeech
  publicServices?: import('../config/public-services').PublicServices
  publicFetchImpl?: typeof fetch
  runtimeFetch?: typeof fetch
}

export function createBackendApp(options: BackendOptions) {
  createCredentials(options.encryptionKey)
  const app = new OpenAPIHono<{}>()
  const auth = createAuth({ ...options, db: options.pools.db })
  app.openAPIRegistry.registerComponent('securitySchemes', 'session', {
    type: 'apiKey',
    in: 'cookie',
    name: sessionCookieName(auth),
  })
  app.use(
    '*',
    cors({
      origin: options.origins,
      credentials: true,
      ...(options.telemetry &&
        options.telemetry !== noopTelemetry && {
          exposeHeaders: ['X-Request-Id'],
        }),
    }),
  )
  app.use('*', async (c, next) => {
    const origin = c.req.header('origin')
    if (origin && !options.origins.includes(origin)) return c.body(null, 403)
    return next()
  })
  app.use('*', httpTelemetry(options.telemetry ?? noopTelemetry))
  if (options.mountApiDocs) {
    const base = new URL(options.baseURL)
    if (
      (options.listen?.host ?? '127.0.0.1') === '127.0.0.1' &&
      base.protocol === 'http:' &&
      ['127.0.0.1', 'localhost'].includes(base.hostname) &&
      (!options.listen || options.listen.port === Number(base.port || 80))
    )
      options.mountApiDocs(app, base.origin)
  }
  app.route(
    '/',
    publicRoutes(async () => {
      let timer: NodeJS.Timeout | undefined
      try {
        const probe = { text: 'SELECT 1', query_timeout: 2000 }
        const healthy = await Promise.race([
          options.pools.appPool.query(probe).then(() => true),
          new Promise<boolean>(resolve => {
            timer = setTimeout(() => resolve(false), 2000)
          }),
        ])
        return healthy ? 200 : 503
      } catch {
        return 503
      } finally {
        clearTimeout(timer)
      }
    }, options.registrationOpen !== false),
  )
  app.route(
    '/',
    guestRoutes({
      telemetry: options.telemetry ?? noopTelemetry,
      db: options.pools.db,
      auth,
      origins: options.origins,
      config: options.publicServices ?? readPublicServices({}),
    }),
  )
  const requireOwner = mountAccessControl(app, auth)
  mountSettings(app, requireOwner, {
    db: options.pools.db,
    credentials: createCredentials(options.encryptionKey),
    modelTester: options.modelTester,
    fetchImpl: options.runtimeFetch,
    webSearchTester: options.webSearchTester,
    openSpeech: options.openSpeech,
  })
  mountDocuments(app, requireOwner, options.pools.db)
  mountRetellings(app, requireOwner, options.pools.db, options.publicServices)
  const apiRoutes = (['GET', 'POST'] as const).map(method =>
    registerApiRoute('/auth/*', {
      method,
      handler: c => auth.handler(c.req.raw),
    }),
  )
  app.route('/', identityRoutes(requireOwner))
  return { app, auth, requireOwner, apiRoutes }
}

export async function startBackend(options: BackendOptions) {
  const { app, apiRoutes, requireOwner } = createBackendApp(options)
  const documents =
    options.telemetry && options.telemetry !== noopTelemetry
      ? createDocumentObserver(options.telemetry)
      : undefined
  const backend = await createBackendStorage(options.pools, apiRoutes, {
    publicServices: options.publicServices,
    documents,
    publicFetchImpl: options.publicFetchImpl,
    observabilityEnabled: options.observabilityEnabled ?? true,
    credentials: createCredentials(options.encryptionKey),
    ...(options.runtimeFetch ? { fetchImpl: options.runtimeFetch } : {}),
  })
  if (!backend.runtime) throw new Error('Backend runtime unavailable')
  mountRetellingReports(
    app,
    requireOwner,
    options.pools.db,
    backend.runtime.resolveDefaultGeneration,
    createWriteProgress(options.pools.db, backend.memoryStore),
    options.telemetry,
  )
  mountConversations(app, requireOwner, {
    db: options.pools.db,
    memory: backend.memory,
    execution: backend.execution,
    runtime: backend.runtime,
  })
  mountChat(app, requireOwner, {
    telemetry: options.telemetry ?? noopTelemetry,
    db: options.pools.db,
    mastra: backend.mastra,
    memory: backend.memory,
    execution: backend.execution,
    runtime: backend.runtime,
  })
  if (!backend.workflow)
    throw new Error('Knowledge workflow runtime is not configured')
  const workflowDeps = {
    documents,
    db: options.pools.db,
    memory: backend.memory,
    execution: backend.execution,
    runtime: backend.runtime,
    workflow: backend.workflow,
    workflows: backend.workflows,
  }
  mountWorkflow(app, requireOwner, workflowDeps)
  const pendingRuns = await options.pools.db
    .select({ id: knowledgeRuns.id, userId: knowledgeRuns.userId })
    .from(knowledgeRuns)
    .where(
      notInArray(knowledgeRuns.status, ['completed', 'failed', 'cancelled']),
    )
  const reconciliationRetries = new Map<string, string>()
  for (const run of pendingRuns) {
    try {
      const owner = await ownerById(options.pools.db, run.userId)
      if (!owner) continue
      await workflowFor(owner, workflowDeps).reconcile(run.id)
    } catch (error) {
      if (!(
        error instanceof Error &&
        'status' in error &&
        error.status === 409
      ))
        throw error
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
          const owner = await ownerById(options.pools.db, userId)
          if (!owner) {
            reconciliationRetries.delete(runId)
            continue
          }
          await workflowFor(owner, workflowDeps).reconcile(runId)
          reconciliationRetries.delete(runId)
        } catch (error) {
          if (!(
            error instanceof Error &&
            'status' in error &&
            error.status === 409
          )) {
            console.error('Knowledge workflow reconciliation failed', {
              runId,
              error: error instanceof Error ? error.name : 'UnknownError',
            })
          }
        }
      }
      if (!reconciliationRetries.size && reconciliationTimer) {
        clearInterval(reconciliationTimer)
        reconciliationTimer = undefined
      }
    })().finally(() => {
      reconciliationPending = undefined
    })
  }
  if (reconciliationRetries.size) {
    reconciliationTimer = setInterval(() => {
      void retryReconciliation()
    }, 1000)
    reconciliationTimer.unref()
  }
  const streams = mountRetellingStream(app, {
    ...(options.telemetry &&
      options.telemetry !== noopTelemetry && { telemetry: options.telemetry }),
    usage: backend.runtime.usage,
    db: options.pools.db,
    requireOwner,
    resolveSpeech: createSpeechResolver({
      publicServices: options.publicServices,
      db: options.pools.db,
      credentials: createCredentials(options.encryptionKey),
    }),
    openSpeech: options.openSpeech ?? openSpeech,
  })
  const routes = new Hono()
  await new MastraServer({ app: routes, mastra: backend.mastra }).init()
  app.all('*', c => routes.fetch(c.req.raw))
  const server = serve({
    fetch: app.fetch,
    websocket: { server: streams.server },
    hostname: options.listen?.host ?? '127.0.0.1',
    port: options.listen?.port ?? Number(new URL(options.baseURL).port),
  })
  await once(server, 'listening')
  const cleanup = createGuestCleanup(
    options.pools.db,
    guestStorage,
    backend.runtime.usage,
    options.telemetry,
  )
  const timer = setInterval(
    () =>
      void cleanup
        .runOnce()
        .catch(() => console.error('Guest maintenance unavailable')),
    60000,
  )
  timer.unref()
  return {
    url: options.baseURL,
    mastra: backend.mastra,
    memory: backend.memory,
    execution: backend.execution,
    store: backend.store,
    workflows: backend.workflows,
    workflow: backend.workflow,
    runtime: backend.runtime,
    close: async () => {
      closing = true
      clearInterval(timer)
      await cleanup.stop()
      if (reconciliationTimer) clearInterval(reconciliationTimer)
      try {
        await streams.close()
        await backend.execution.shutdown()
      } finally {
        await reconciliationPending
        try {
          await new Promise<void>((resolve, reject) =>
            server.close(error => (error ? reject(error) : resolve())),
          )
        } finally {
          await backend.close()
        }
      }
    },
  }
}
