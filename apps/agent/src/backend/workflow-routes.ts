import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { ExecutionError } from './execution'
import { MemoryError } from './memory'
import { RuntimeError } from './runtime'
import { SettingsError } from './settings'
import type { Owner } from './server'
import { KnowledgeWorkflowError, workflowFor, type BackendWorkflow } from './workflow'

type Env = { Variables: { owner: Owner } }
type WorkflowRouteDeps = Parameters<typeof workflowFor>[1]

function threadId(value: string | undefined): string {
  if (!value || value.length > 128) throw new KnowledgeWorkflowError(400, 'Invalid threadId')
  return value
}

function rejectClientIdentity(c: Context<Env>) {
  if (c.req.query('userId') !== undefined || c.req.query('resourceId') !== undefined) throw new KnowledgeWorkflowError(400, 'Client identity is not accepted')
}

async function parseJson(c: Context<Env>): Promise<unknown> {
  try { return await c.req.json() } catch { throw new KnowledgeWorkflowError(400, 'Invalid JSON body') }
}

async function parseEmptyJson(c: Context<Env>): Promise<void> {
  const raw = await c.req.text()
  let body: unknown = {}
  if (raw) {
    try { body = JSON.parse(raw) } catch { throw new KnowledgeWorkflowError(400, 'Invalid JSON body') }
  }
  if (!z.object({}).strict().safeParse(body).success) throw new KnowledgeWorkflowError(400, 'Invalid request')
}

function errorResponse(error: unknown): Response {
  if (error && typeof error === 'object' && 'status' in error && [401, 503].includes(Number(error.status))) return new Response(null, { status: Number(error.status) as 401 | 503 })
  if (error instanceof KnowledgeWorkflowError || error instanceof MemoryError || error instanceof RuntimeError || error instanceof SettingsError || error instanceof ExecutionError) return Response.json({ error: error.message }, { status: error.status })
  if (error instanceof SyntaxError || error instanceof z.ZodError) return Response.json({ error: 'Invalid request' }, { status: 400 })
  return Response.json({ error: 'Internal server error' }, { status: 500 })
}

export function mountWorkflow(app: Hono, requireOwner: (headers: Headers) => Promise<Owner>, deps: WorkflowRouteDeps) {
  const routes = new Hono<Env>()
  routes.use('*', async (c, next) => {
    try { c.set('owner', await requireOwner(c.req.raw.headers)); await next() }
    catch (error) {
      if (error && typeof error === 'object' && 'status' in error && [401, 503].includes(Number(error.status))) return c.body(null, Number(error.status) as 401 | 503)
      return c.body(null, 503)
    }
  })
  const handler = (operation: (c: Context<Env>, workflow: BackendWorkflow) => Promise<Response>) => async (c: Context<Env>) => {
    try { return await operation(c, workflowFor(c.get('owner'), deps)) } catch (error) { return errorResponse(error) }
  }
  routes.post('/:threadId/start', handler(async (c, workflow) => {
    rejectClientIdentity(c)
    await parseEmptyJson(c)
    return c.json(await workflow.start(threadId(c.req.param('threadId'))), 201)
  }))
  routes.get('/runs', handler(async (c, workflow) => {
    rejectClientIdentity(c)
    return c.json({ runs: await workflow.list(threadId(c.req.query('threadId'))) })
  }))
  routes.get('/runs/:runId', handler(async (c, workflow) => {
    rejectClientIdentity(c)
    return c.json({ run: await workflow.get(c.req.param('runId')!) })
  }))
  routes.post('/runs/:runId/resume', handler(async (c, workflow) => {
    rejectClientIdentity(c)
    return c.json(await workflow.resume(c.req.param('runId')!, await parseJson(c)), 202)
  }))
  routes.post('/runs/:runId/draft', handler(async (c, workflow) => {
    rejectClientIdentity(c)
    return c.json(await workflow.saveDraft(c.req.param('runId')!, await parseJson(c)))
  }))
  app.route('/knowledge-workflow', routes)
}
