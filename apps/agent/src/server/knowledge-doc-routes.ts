import { registerApiRoute, type ApiRoute } from '@mastra/core/server'
import type { Context } from 'hono'
import { z } from 'zod'

import type { ConversationMemory } from './conversation-service'
import {
  ConversationNotFoundError,
  ConversationValidationError,
} from './conversation-service'
import {
  KnowledgeDocConflictError,
  KnowledgeDocService,
} from './knowledge-doc-service'
import type { KnowledgeDocWorkflow } from '../mastra/workflows/knowledge-doc'

const resourceIdSchema = z
  .string()
  .trim()
  .min(1, 'resourceId is required')
  .max(128)
const threadIdSchema = z.string().trim().min(1, 'threadId is required').max(128)
const createBodySchema = z.object({
  resourceId: resourceIdSchema,
  threadId: threadIdSchema,
})
const resumeBodySchema = z.object({
  resourceId: resourceIdSchema,
  outline: z.string().optional(),
  document: z.string().optional(),
})
const draftBodySchema = z.object({
  resourceId: resourceIdSchema,
  content: z.string(),
})
const revealBodySchema = z.object({
  resourceId: resourceIdSchema,
})

type KnowledgeDocRouteDeps = {
  getMemory: () => Promise<ConversationMemory>
  getWorkflow: () => KnowledgeDocWorkflow
  revealPath: (filePath: string) => void
}

function parseWith<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    throw new ConversationValidationError(
      parsed.error.issues[0]?.message ?? 'Invalid request',
    )
  }
  return parsed.data
}

async function parseJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json()
  } catch {
    throw new ConversationValidationError('Invalid JSON body')
  }
}

function queryResourceId(c: Context): string {
  return parseWith(resourceIdSchema, c.req.query('resourceId'))
}

function pathRunId(c: Context): string {
  return c.req.param('runId') ?? ''
}

function errorResponse(c: Context, error: unknown): Response {
  if (error instanceof ConversationValidationError) {
    return c.json({ error: error.message }, 400)
  }
  if (error instanceof ConversationNotFoundError) {
    return c.json({ error: error.message }, 404)
  }
  if (error instanceof KnowledgeDocConflictError) {
    return c.json({ error: error.message }, 409)
  }
  return c.json({ error: 'Internal server error' }, 500)
}

function handle(
  deps: KnowledgeDocRouteDeps,
  operation: (service: KnowledgeDocService, c: Context) => Promise<Response>,
) {
  return async (c: Context): Promise<Response> => {
    try {
      const service = new KnowledgeDocService(deps)
      return await operation(service, c)
    } catch (error) {
      return errorResponse(c, error)
    }
  }
}

export function createKnowledgeDocRoutes(
  deps: KnowledgeDocRouteDeps,
): ApiRoute[] {
  return [
    registerApiRoute('/knowledge-docs/runs', {
      method: 'POST',
      handler: handle(deps, async (service, c) => {
        const body = parseWith(createBodySchema, await parseJson(c))
        return c.json(await service.start(body.resourceId, body.threadId), 201)
      }),
    }),
    registerApiRoute('/knowledge-docs/runs', {
      method: 'GET',
      handler: handle(deps, async (service, c) => {
        const threadId = parseWith(threadIdSchema, c.req.query('threadId'))
        return c.json({
          runs: await service.list(queryResourceId(c), threadId),
        })
      }),
    }),
    registerApiRoute('/knowledge-docs/runs/:runId', {
      method: 'GET',
      handler: handle(deps, async (service, c) =>
        c.json({ run: await service.get(queryResourceId(c), pathRunId(c)) }),
      ),
    }),
    registerApiRoute('/knowledge-docs/runs/:runId/resume', {
      method: 'POST',
      handler: handle(deps, async (service, c) => {
        const body = parseWith(resumeBodySchema, await parseJson(c))
        const result = await service.resume(body.resourceId, pathRunId(c), {
          ...(body.outline === undefined ? {} : { outline: body.outline }),
          ...(body.document === undefined ? {} : { document: body.document }),
        })
        return c.json(result, 202)
      }),
    }),
    registerApiRoute('/knowledge-docs/runs/:runId/draft', {
      method: 'PATCH',
      handler: handle(deps, async (service, c) => {
        const body = parseWith(draftBodySchema, await parseJson(c))
        await service.saveDraft(body.resourceId, pathRunId(c), body.content)
        return c.body(null, 204)
      }),
    }),
    registerApiRoute('/knowledge-docs/runs/:runId/reveal', {
      method: 'POST',
      handler: handle(deps, async (service, c) => {
        const body = parseWith(revealBodySchema, await parseJson(c))
        await service.reveal(body.resourceId, pathRunId(c))
        return c.body(null, 204)
      }),
    }),
  ]
}
