import type { Context, Hono } from 'hono'
import { z } from 'zod'
import type { Owner } from '../../auth/identity'
import type { BackendPools } from '../../db/pools'
import { DocumentError } from '../../services/document/documents'
import { RetellingError, sessionsFor } from '../../services/retelling/sessions'
import type { BackendRuntime } from '../../runtime/runtime'
import { createSaveReport } from '../../services/retelling/reports'
import { HttpError } from '../middleware/access'

const mode = z.enum(['closed', 'outline', 'reference'])
const createSchema = z.strictObject({ documentId: z.uuid(), mode })
const patchSchema = z
  .strictObject({
    revision: z.int().nonnegative(),
    mode: mode.optional(),
    edits: z
      .array(
        z.strictObject({
          segmentId: z.uuid(),
          text: z.string().refine(value => !/[\0\p{Cs}]/u.test(value)),
        }),
      )
      .min(1)
      .optional(),
  })
  .refine(body => body.mode !== undefined || body.edits !== undefined)

function retellingHandler(
  requireOwner: (headers: Headers) => Promise<Owner>,
  db: BackendPools['db'],
) {
  return (
      operation: (
        c: Context,
        store: ReturnType<typeof sessionsFor>,
        owner: Owner,
      ) => Promise<Response>,
    ) =>
    async (c: Context) => {
      try {
        const owner = await requireOwner(c.req.raw.headers)
        return await operation(c, sessionsFor(owner, db), owner)
      } catch (error) {
        if (error instanceof HttpError)
          return c.json({ error: error.code }, error.status as 401 | 409 | 503)
        if (error instanceof z.ZodError || error instanceof SyntaxError)
          return c.json({ error: 'Invalid request' }, 400)
        if (error instanceof RetellingError)
          return c.json({ error: error.message }, error.status)
        if (error instanceof DocumentError && error.status === 404)
          return c.json({ error: error.message }, 404)
        return c.json({ error: 'Internal server error' }, 500)
      }
    }
}

const path = '/retellings/:id{[0-9a-f-]+}'
const submitSchema = z.strictObject({
  transcriptVersion: z.int().nonnegative(),
})

export function mountRetellingReports(
  app: Hono,
  requireOwner: (headers: Headers) => Promise<Owner>,
  db: BackendPools['db'],
  resolveModel: BackendRuntime['resolveDefaultGeneration'],
) {
  const handler = retellingHandler(requireOwner, db)
  const saveReport = createSaveReport(db, resolveModel)
  app.post(
    path + '/reports',
    handler(async (c, _store, owner) => {
      const { transcriptVersion } = submitSchema.parse(await c.req.json())
      return c.json(
        await saveReport(owner, c.req.param('id')!, transcriptVersion),
      )
    }),
  )
}

export function mountRetellings(
  app: Hono,
  requireOwner: (headers: Headers) => Promise<Owner>,
  db: BackendPools['db'],
) {
  const handler = retellingHandler(requireOwner, db)
  app.post(
    '/retellings',
    handler(async (c, store) =>
      c.json(await store.create(createSchema.parse(await c.req.json()))),
    ),
  )
  app.get(
    path,
    handler(async (c, store) => c.json(await store.get(c.req.param('id')!))),
  )
  app.patch(
    path,
    handler(async (c, store) => {
      const { revision, mode, edits } = patchSchema.parse(await c.req.json())
      return c.json(
        await store.patch(c.req.param('id')!, {
          revision,
          ...(mode && { mode }),
          ...(edits && { edits }),
        }),
      )
    }),
  )
}
