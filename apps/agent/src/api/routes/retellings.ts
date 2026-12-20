import type { Context, Hono } from 'hono'
import { z } from 'zod'
import type { Owner } from '../../auth/identity'
import type { BackendPools } from '../../db/pools'
import { DocumentError } from '../../services/document/documents'
import { RetellingError, sessionsFor } from '../../services/retelling/sessions'
import type { BackendRuntime } from '../../runtime/runtime'
import { createSaveReport } from '../../services/retelling/reports'
import { createFinish } from '../../services/retelling/finish'
import { overviewFor } from '../../services/retelling/overview'
import type { createWriteProgress } from '../../services/retelling/progress'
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
          return c.json(
            { error: error.message, code: error.code },
            error.status,
          )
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
const finishSchema = submitSchema.extend({ reportId: z.uuid() })
const overviewSchema = z.strictObject({
  date: z.iso.date(),
  timeZone: z.string().min(1).max(100),
})
const historySchema = z.strictObject({ documentId: z.uuid() })

export function mountRetellingReports(
  app: Hono,
  requireOwner: (headers: Headers) => Promise<Owner>,
  db: BackendPools['db'],
  resolveModel: BackendRuntime['resolveDefaultGeneration'],
  writeProgress: ReturnType<typeof createWriteProgress>,
) {
  const handler = retellingHandler(requireOwner, db)
  const saveReport = createSaveReport(db, resolveModel)
  const finish = createFinish(db, writeProgress)
  app.post(
    path + '/finish',
    handler(async (c, _store, owner) => {
      const input = finishSchema.parse(await c.req.json())
      return c.json(await finish(owner, c.req.param('id')!, input))
    }),
  )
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
    '/retellings/overview',
    handler(async (c, _store, owner) => {
      const { date, timeZone } = overviewSchema.parse(c.req.query())
      return c.json(await overviewFor(owner, db).overview(date, timeZone))
    }),
  )
  app.get(
    '/retellings/history',
    handler(async (c, _store, owner) => {
      const { documentId } = historySchema.parse(c.req.query())
      return c.json(await overviewFor(owner, db).history(documentId))
    }),
  )
  app.get(
    path,
    handler(async (c, store) => c.json(await store.detail(c.req.param('id')!))),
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
