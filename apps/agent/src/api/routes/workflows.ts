import { requestContext } from '../http-telemetry'
import type { Hono, Context } from 'hono'

import { publicError } from '../../services/guest/errors'
import { DocumentError } from '../../services/document/documents'
import { ExecutionError } from '../../services/execution/execution'
import { MemoryError } from '../../services/conversation/memory'
import { RuntimeError } from '../../runtime/runtime'
import { SettingsError } from '../../services/settings/settings'
import type { Owner } from '../../auth/identity'
import {
  KnowledgeWorkflowError,
  workflowFor,
} from '../../services/document/workflow'

import { OpenAPIHono } from '@hono/zod-openapi'
import { HTTPException } from 'hono/http-exception'
import { internalError, output, businessError, statusOutput } from '../openapi'
import * as spec from './workflows.routes'

type WorkflowRouteDeps = Parameters<typeof workflowFor>[1]
function rejectClientIdentity(c: Context<Env>) {
  if (
    c.req.query('userId') !== undefined ||
    c.req.query('resourceId') !== undefined
  )
    throw new KnowledgeWorkflowError(400, 'Client identity is not accepted')
}

type Env = { Variables: { store: ReturnType<typeof workflowFor> } }
export function mountWorkflow(
  app: Hono,
  requireOwner: (headers: Headers) => Promise<Owner>,
  deps: WorkflowRouteDeps,
) {
  app.route('/', workflowRoutes(requireOwner, deps))
}
export function workflowRoutes(
  requireOwner: (headers: Headers) => Promise<Owner>,
  deps: WorkflowRouteDeps,
) {
  const routes = new OpenAPIHono<Env>({
    defaultHook: (result, c) => {
      if (result.success) return
      if (result.target === 'query')
        return c.json({ error: 'Invalid threadId' }, 400)
      if (c.req.routePath === spec.resume.getRoutingPath())
        return c.json({ error: 'Invalid resume payload' }, 400)
      if (
        c.req.routePath === spec.draft.getRoutingPath() &&
        result.error.issues.every(issue => issue.code === 'custom')
      )
        return c.json({ error: 'Invalid draft content' }, 400)
      return c.json({ error: 'Invalid request' }, 400)
    },
  })
  routes.use('/knowledge-docs/runs/*', async (c, next) => {
    c.set(
      'store',
      workflowFor(await requireOwner(c.req.raw.headers), {
        ...deps,
        context: requestContext(c.req.raw),
      }),
    )
    rejectClientIdentity(c)
    await next()
  })
  routes.onError((error, c) => {
    const issue = publicError(error)
    if (issue) return Response.json(issue.payload(), { status: issue.status })
    if (error instanceof DocumentError)
      return businessError(c, spec, error.status, {
        error: error.message,
        code: error.message,
      })
    if (error instanceof HTTPException && [400, 415].includes(error.status))
      return c.json({ error: 'Invalid JSON body' }, 400)
    if (
      error instanceof KnowledgeWorkflowError ||
      error instanceof MemoryError ||
      error instanceof RuntimeError ||
      error instanceof SettingsError ||
      error instanceof ExecutionError
    ) {
      if (error.status === 503) return c.body(null, 503)
      const code =
        error instanceof KnowledgeWorkflowError ? error.code : undefined
      return businessError(c, spec, error.status, {
        error: error.message,
        code,
      })
    }
    return internalError(c)
  })
  return routes
    .openapi(spec.start, async c =>
      c.json(
        statusOutput(
          spec.start,
          201,
          await c.get('store').start(c.req.valid('json').threadId),
        ),
        201,
      ),
    )
    .openapi(spec.listRuns, async c =>
      c.json(
        output(spec.listRuns, {
          runs: await c.get('store').list(c.req.valid('query').threadId),
        }),
        200,
      ),
    )
    .openapi(spec.getRun, async c =>
      c.json(
        output(spec.getRun, {
          run: await c.get('store').get(c.req.valid('param').runId),
        }),
        200,
      ),
    )
    .openapi(spec.cancel, async c => {
      const run = await c
        .get('store')
        .cancel(c.req.valid('param').runId, c.req.valid('json').discardDraft)
      return run.status === 'cancelling'
        ? c.json(statusOutput(spec.cancel, 202, { run }), 202)
        : c.json(output(spec.cancel, { run }), 200)
    })
    .openapi(spec.resume, async c =>
      c.json(
        statusOutput(
          spec.resume,
          202,
          await c
            .get('store')
            .resume(c.req.valid('param').runId, c.req.valid('json')),
        ),
        202,
      ),
    )
    .openapi(spec.draft, async c => {
      await c
        .get('store')
        .saveDraft(c.req.valid('param').runId, c.req.valid('json').content)
      return c.body(null, 204)
    })
}
