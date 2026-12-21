import { OpenAPIHono } from '@hono/zod-openapi'
import type { Context, Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { Owner } from '../../auth/identity'
import {
  settingsFor,
  SettingsError,
  type SettingsDeps,
} from '../../services/settings/settings'
import { internalError, output, businessError } from '../openapi'
import * as spec from './settings.routes'

type Env = { Variables: { store: ReturnType<typeof settingsFor> } }
function version(c: Context<Env>) {
  const match = /^"(\d+)"$/.exec(c.req.header('if-match') ?? '')
  if (!match) throw new SettingsError(400, 'If-Match version required')
  return Number(match[1])
}
export function settingsRoutes(
  requireOwner: (headers: Headers) => Promise<Owner>,
  deps: SettingsDeps,
) {
  const routes = new OpenAPIHono<Env>({
    defaultHook: (result, c) => {
      if (!result.success) return c.json({ error: 'Invalid request' }, 400)
    },
  })
  routes.use('/settings/*', async (c, next) => {
    c.set('store', settingsFor(await requireOwner(c.req.raw.headers), deps))
    await next()
  })
  routes.onError((error, c) => {
    if (error instanceof HTTPException && [400, 415].includes(error.status))
      return c.json({ error: 'Invalid request' }, 400)
    if (error instanceof SettingsError) {
      return businessError(c, spec, error.status, {
        error: error.message,
        ...(error.results === undefined ? {} : { results: error.results }),
      })
    }
    return internalError(c)
  })
  return routes
    .openapi(spec.read, async c =>
      c.json(output(spec.read, await c.get('store').getSettings()), 200),
    )
    .openapi(spec.readSpeech, async c =>
      c.json(output(spec.readSpeech, await c.get('store').getSpeech()), 200),
    )
    .openapi(spec.saveSpeech, async c =>
      c.json(
        output(
          spec.saveSpeech,
          await c
            .get('store')
            .saveSpeech(version(c), c.req.valid('json'), c.req.raw.signal),
        ),
        200,
      ),
    )
    .openapi(spec.connect, async c => {
      const result = output(
        spec.connect,
        await c
          .get('store')
          .connectServices(version(c), c.req.valid('json'), c.req.raw.signal),
      )
      return result.results.some(r => r.status === 'failed') &&
        !result.results.some(r => r.status === 'saved')
        ? c.json(result, 422)
        : c.json(result, 200)
    })
    .openapi(spec.manage, async c => {
      const result = output(
        spec.manage,
        await c
          .get('store')
          .manageService(version(c), c.req.valid('json'), c.req.raw.signal),
      )
      return result.results.some(r => r.status === 'failed') &&
        !result.results.some(r => r.status === 'saved')
        ? c.json(result, 422)
        : c.json(result, 200)
    })
    .openapi(spec.create, async c =>
      c.json(
        output(
          spec.create,
          await c.get('store').createModels(version(c), c.req.valid('json')),
        ),
        200,
      ),
    )
    .openapi(spec.update, async c =>
      c.json(
        output(
          spec.update,
          await c
            .get('store')
            .updateModel(
              version(c),
              c.req.valid('param').id,
              c.req.valid('json'),
            ),
        ),
        200,
      ),
    )
    .openapi(spec.remove, async c =>
      c.json(
        output(
          spec.remove,
          await c.get('store').deleteModel(version(c), c.req.valid('param').id),
        ),
        200,
      ),
    )
    .openapi(spec.search, async c =>
      c.json(
        output(
          spec.search,
          await c
            .get('store')
            .saveWebSearch(version(c), c.req.valid('json').apiKey),
        ),
        200,
      ),
    )
    .openapi(spec.workflow, async c =>
      c.json(
        output(
          spec.workflow,
          await c
            .get('store')
            .saveWorkflowModels(version(c), c.req.valid('json')),
        ),
        200,
      ),
    )
    .openapi(spec.defaults, async c =>
      c.json(
        output(
          spec.defaults,
          await c
            .get('store')
            .saveConversationDefaults(version(c), c.req.valid('json')),
        ),
        200,
      ),
    )
}
export function mountSettings(
  app: Hono,
  requireOwner: (headers: Headers) => Promise<Owner>,
  deps: SettingsDeps,
) {
  app.route('/', settingsRoutes(requireOwner, deps))
}
