import type { Telemetry } from '../../observability/telemetry'
import { requestContext } from '../http-telemetry'
import { PublicServiceError, publicError } from '../../services/guest/errors'
import { createUsage } from '../../services/guest/usage'
import type { PublicServices } from '../../config/public-services'
import type { Context, Hono } from 'hono'
import { OpenAPIHono } from '@hono/zod-openapi'
import type { Owner } from '../../auth/identity'
import type { BackendPools } from '../../db/pools'
import { DocumentError } from '../../services/document/documents'
import { RetellingError, sessionsFor } from '../../services/retelling/sessions'
import type { BackendRuntime } from '../../runtime/runtime'
import { createSaveReport } from '../../services/retelling/reports'
import { createFinish } from '../../services/retelling/finish'
import { overviewFor } from '../../services/retelling/overview'
import type { createWriteProgress } from '../../services/retelling/progress'
import { HTTPException } from 'hono/http-exception'
import { output, businessError, internalError } from '../openapi'
import * as spec from './retellings.routes'

type Env = {}
function group() {
  const routes = new OpenAPIHono<Env>({
    defaultHook: (result, c) => {
      if (!result.success) return c.json({ error: 'Invalid request' }, 400)
    },
  })
  routes.onError((error, c) => {
    const issue = publicError(error)
    if (issue) return Response.json(issue.payload(), { status: issue.status })
    if (error instanceof HTTPException && error.status === 400)
      return c.json({ error: 'Invalid request' }, 400)
    if (
      error instanceof RetellingError ||
      (error instanceof DocumentError && error.status === 404)
    ) {
      const data = {
        error: error.message,
        code: error instanceof RetellingError ? error.code : undefined,
      }
      return businessError(c, spec, error.status, data)
    }
    return internalError(c)
  })
  return routes
}
export function mountRetellingReports(
  app: Hono,
  requireOwner: (headers: Headers) => Promise<Owner>,
  db: BackendPools['db'],
  resolveModel: BackendRuntime['resolveDefaultGeneration'],
  writeProgress: ReturnType<typeof createWriteProgress>,
  telemetry?: Telemetry,
) {
  app.route(
    '/',
    reportRoutes(requireOwner, db, resolveModel, writeProgress, telemetry),
  )
}
export function reportRoutes(
  requireOwner: (headers: Headers) => Promise<Owner>,
  db: BackendPools['db'],
  resolveModel: BackendRuntime['resolveDefaultGeneration'],
  writeProgress: ReturnType<typeof createWriteProgress>,
  telemetry?: Telemetry,
) {
  const owner = (c: Context) => requireOwner(c.req.raw.headers)
  const saveReport = createSaveReport(db, resolveModel, telemetry)
  const finish = createFinish(db, writeProgress)
  return group()
    .openapi(spec.finishRetelling, async c =>
      c.json(
        output(
          spec.finishRetelling,
          await finish(
            await owner(c),
            c.req.valid('param').id,
            c.req.valid('json'),
          ),
        ),
        200,
      ),
    )
    .openapi(spec.saveReport, async c =>
      c.json(
        output(
          spec.saveReport,
          await saveReport(
            await owner(c),
            c.req.valid('param').id,
            c.req.valid('json').transcriptVersion,
            requestContext(c.req.raw),
          ),
        ),
        200,
      ),
    )
}
export function mountRetellings(
  app: Hono,
  requireOwner: (headers: Headers) => Promise<Owner>,
  db: BackendPools['db'],
  services?: PublicServices,
) {
  app.route('/', retellingRoutes(requireOwner, db, services))
}
export function retellingRoutes(
  requireOwner: (headers: Headers) => Promise<Owner>,
  db: BackendPools['db'],
  services?: PublicServices,
) {
  const owner = (c: Context) => requireOwner(c.req.raw.headers)
  const store = async (c: Context) => sessionsFor(await owner(c), db)
  return group()
    .openapi(spec.createRetelling, async c => {
      const current = await owner(c)
      if (current.kind === 'anonymous') {
        if (!services || services.model?.entry.structuredOutput === false)
          throw new PublicServiceError('model')
        const usage = createUsage(db, services)
        await usage.check(current, 'model')
        await usage.check(current, 'speech')
      }
      return c.json(
        output(
          spec.createRetelling,
          await sessionsFor(current, db).create(c.req.valid('json')),
        ),
        200,
      )
    })
    .openapi(spec.retellingOverview, async c => {
      const { date, timeZone } = c.req.valid('query')
      return c.json(
        output(
          spec.retellingOverview,
          await overviewFor(await owner(c), db).overview(date, timeZone),
        ),
        200,
      )
    })
    .openapi(spec.retellingHistory, async c =>
      c.json(
        output(
          spec.retellingHistory,
          await overviewFor(await owner(c), db).history(
            c.req.valid('query').documentId,
          ),
        ),
        200,
      ),
    )
    .openapi(spec.getRetelling, async c =>
      c.json(
        output(
          spec.getRetelling,
          await (await store(c)).detail(c.req.valid('param').id),
        ),
        200,
      ),
    )
    .openapi(spec.patchRetelling, async c =>
      c.json(
        output(
          spec.patchRetelling,
          await (
            await store(c)
          ).patch(c.req.valid('param').id, c.req.valid('json')),
        ),
        200,
      ),
    )
}
