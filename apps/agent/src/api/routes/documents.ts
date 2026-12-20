import { isUtf8 } from 'node:buffer'
import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { documentsFor, DocumentError } from '../../services/document/documents'
import type { BackendPools } from '../../db/pools'
import type { Owner } from '../../auth/identity'

type Env = { Variables: { owner: Owner } }
export function mountDocuments(
  app: Hono,
  requireOwner: (headers: Headers) => Promise<Owner>,
  db: BackendPools['db'],
) {
  const routes = new Hono<Env>()
  routes.use('*', async (c, next) => {
    try {
      c.set('owner', await requireOwner(c.req.raw.headers))
      await next()
    } catch (error) {
      if (
        error &&
        typeof error === 'object' &&
        'status' in error &&
        [401, 503].includes(Number(error.status))
      )
        return c.body(null, Number(error.status) as 401 | 503)
      return c.json({ error: 'identity_unavailable' }, 503)
    }
  })
  const handler =
    (
      operation: (
        c: Context<Env>,
        store: ReturnType<typeof documentsFor>,
      ) => Promise<Response>,
    ) =>
    async (c: Context<Env>) => {
      try {
        return await operation(c, documentsFor(c.get('owner'), db))
      } catch (error) {
        if (error instanceof SyntaxError || error instanceof z.ZodError)
          return c.json({ error: 'Invalid request' }, 400)
        if (error instanceof DocumentError)
          return c.json({ error: error.message }, error.status as 400)
        return c.json({ error: 'Internal server error' }, 500)
      }
    }
  routes.get(
    '/',
    handler(async (c, store) =>
      c.json({
        documents: await store.list({
          tab: (c.req.query('tab') ?? 'recent') as 'recent' | 'favorites',
          sort: (c.req.query('sort') ?? 'recent') as 'recent' | 'created',
          query: c.req.query('q') ?? '',
        }),
      }),
    ),
  )
  routes.post(
    '/import',
    handler(async (c, store) => {
      // Request.json() 会用替代字符静默修复无效字节，导入前先校验原始编码。
      const body = await c.req.arrayBuffer()
      if (!isUtf8(body)) throw new DocumentError(400, 'Invalid UTF-8')
      const input = z
        .strictObject({ fileName: z.string(), content: z.string() })
        .parse(JSON.parse(new TextDecoder().decode(body)))
      return c.json({ document: await store.importMarkdown(input) })
    }),
  )
  routes.post(
    '/:id/visit',
    handler(async (c, store) =>
      c.json({ document: await store.visit(c.req.param('id')!) }),
    ),
  )
  routes.patch(
    '/:id',
    handler(async (c, store) =>
      c.json({
        document: await store.update(
          c.req.param('id')!,
          z.object({ content: z.string() }).parse(await c.req.json()).content,
        ),
      }),
    ),
  )
  routes.patch(
    '/:id/favorite',
    handler(async (c, store) =>
      c.json({
        document: await store.setFavorite(
          c.req.param('id')!,
          z.object({ favorite: z.boolean() }).parse(await c.req.json())
            .favorite,
        ),
      }),
    ),
  )
  routes.delete(
    '/:id',
    handler(async (c, store) => {
      await store.delete(c.req.param('id')!)
      return c.body(null, 204)
    }),
  )
  app.route('/knowledge-docs', routes)
}
