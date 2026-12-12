import { registerApiRoute, type ApiRoute } from '@mastra/core/server'
import type { Context } from 'hono'
import { z } from 'zod'

import {
  ConversationNotFoundError,
  ConversationValidationError,
} from './conversation-service'
import { KnowledgeDocumentService } from './knowledge-document-service'
import type { KnowledgeDocumentRepository } from './knowledge-document-repository'

const resourceIdSchema = z
  .string()
  .trim()
  .min(1, 'resourceId is required')
  .max(128)
const documentIdSchema = z
  .string()
  .trim()
  .min(1, 'documentId is required')
  .max(128)
const listQuerySchema = z.object({
  resourceId: resourceIdSchema,
  tab: z.enum(['recent', 'favorites']).optional().default('recent'),
  q: z
    .string()
    .trim()
    .refine(
      value => Array.from(value).length <= 100,
      'Query must contain at most 100 characters',
    )
    .optional()
    .default(''),
  sort: z.enum(['recent', 'created']).optional().default('recent'),
})
const visitBodySchema = z.object({ resourceId: resourceIdSchema })
const updateBodySchema = z.object({
  resourceId: resourceIdSchema,
  content: z.string(),
})
const favoriteBodySchema = z.object({
  resourceId: resourceIdSchema,
  favorite: z.boolean(),
})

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

function errorResponse(c: Context, error: unknown): Response {
  if (error instanceof ConversationValidationError) {
    return c.json({ error: error.message }, 400)
  }
  if (error instanceof ConversationNotFoundError) {
    return c.json({ error: error.message }, 404)
  }
  return c.json({ error: 'Internal server error' }, 500)
}

function handle(
  repository: KnowledgeDocumentRepository,
  operation: (
    service: KnowledgeDocumentService,
    c: Context,
  ) => Promise<Response>,
) {
  return async (c: Context): Promise<Response> => {
    try {
      return await operation(new KnowledgeDocumentService(repository), c)
    } catch (error) {
      return errorResponse(c, error)
    }
  }
}

export function createKnowledgeDocumentRoutes(
  repository: KnowledgeDocumentRepository,
): ApiRoute[] {
  return [
    registerApiRoute('/knowledge-docs', {
      method: 'GET',
      handler: handle(repository, async (service, c) => {
        const query = parseWith(listQuerySchema, c.req.query())
        return c.json({
          documents: await service.list(query.resourceId, {
            tab: query.tab,
            query: query.q,
            sort: query.sort,
          }),
        })
      }),
    }),
    registerApiRoute('/knowledge-docs/:documentId/visit', {
      method: 'POST',
      handler: handle(repository, async (service, c) => {
        const body = parseWith(visitBodySchema, await parseJson(c))
        const documentId = parseWith(
          documentIdSchema,
          c.req.param('documentId'),
        )
        return c.json({
          document: await service.visit(body.resourceId, documentId),
        })
      }),
    }),
    registerApiRoute('/knowledge-docs/:documentId', {
      method: 'PATCH',
      handler: handle(repository, async (service, c) => {
        const body = parseWith(updateBodySchema, await parseJson(c))
        const documentId = parseWith(
          documentIdSchema,
          c.req.param('documentId'),
        )
        return c.json({
          document: await service.update(
            body.resourceId,
            documentId,
            body.content,
          ),
        })
      }),
    }),
    registerApiRoute('/knowledge-docs/:documentId/favorite', {
      method: 'PATCH',
      handler: handle(repository, async (service, c) => {
        const body = parseWith(favoriteBodySchema, await parseJson(c))
        const documentId = parseWith(
          documentIdSchema,
          c.req.param('documentId'),
        )
        return c.json({
          document: await service.setFavorite(
            body.resourceId,
            documentId,
            body.favorite,
          ),
        })
      }),
    }),
    registerApiRoute('/knowledge-docs/:documentId', {
      method: 'DELETE',
      handler: handle(repository, async (service, c) => {
        const resourceId = parseWith(
          resourceIdSchema,
          c.req.query('resourceId'),
        )
        const documentId = parseWith(
          documentIdSchema,
          c.req.param('documentId'),
        )
        await service.delete(resourceId, documentId)
        return c.body(null, 204)
      }),
    }),
  ]
}
