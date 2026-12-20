import { isUtf8 } from 'node:buffer'
import type { Hono } from 'hono'

import { documentsFor, DocumentError } from '../../services/document/documents'
import type { BackendPools } from '../../db/pools'
import type { Owner } from '../../auth/identity'

import { OpenAPIHono } from '@hono/zod-openapi'
import { HTTPException } from 'hono/http-exception'
import { internalError, output, apiError, parseOutput } from '../openapi'
import * as spec from './documents.routes'
type Env = { Variables: { store: ReturnType<typeof documentsFor> } }
export function mountDocuments(
  app: Hono,
  requireOwner: (headers: Headers) => Promise<Owner>,
  db: BackendPools['db'],
) {
  app.route('/', documentRoutes(requireOwner, db))
}
export function documentRoutes(
  requireOwner: (headers: Headers) => Promise<Owner>,
  db: BackendPools['db'],
) {
  const routes = new OpenAPIHono<Env>({
    defaultHook: (result, c) => {
      if (!result.success) return c.json({ error: 'Invalid request' }, 400)
    },
  })
  routes.use('/knowledge-docs/*', async (c, next) => {
    c.set('store', documentsFor(await requireOwner(c.req.raw.headers), db))

    await next()
  })
  routes.onError((error, c) => {
    if (error instanceof HTTPException && [400, 415].includes(error.status))
      return c.json({ error: 'Invalid request' }, 400)
    if (error instanceof DocumentError)
      return c.json(
        parseOutput(
          apiError,
          { error: error.message },
          'documents',
          error.status,
        ),
        error.status as 400 | 404 | 409,
      )
    return internalError(c)
  })
  return routes
    .openapi(spec.listDocuments, async c => {
      const { tab, sort, q } = c.req.valid('query')
      return c.json(
        output(spec.listDocuments, {
          documents: await c.get('store').list({ tab, sort, query: q }),
        }),
        200,
      )
    })
    .openapi(spec.importMarkdown, async c =>
      c.json(
        output(spec.importMarkdown, {
          document: await c.get('store').importMarkdown(c.req.valid('json')),
        }),
        200,
      ),
    )
    .openapi(spec.visit, async c =>
      c.json(
        output(spec.visit, {
          document: await c.get('store').visit(c.req.valid('param').id),
        }),
        200,
      ),
    )
    .openapi(spec.update, async c =>
      c.json(
        output(spec.update, {
          document: await c
            .get('store')
            .update(c.req.valid('param').id, c.req.valid('json').content),
        }),
        200,
      ),
    )
    .openapi(spec.favorite, async c =>
      c.json(
        output(spec.favorite, {
          document: await c
            .get('store')
            .setFavorite(c.req.valid('param').id, c.req.valid('json').favorite),
        }),
        200,
      ),
    )
    .openapi(spec.remove, async c => {
      await c.get('store').delete(c.req.valid('param').id)
      return c.body(null, 204)
    })
}
