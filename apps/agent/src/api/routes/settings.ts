import type { Owner } from '../../auth/identity'
import { Hono, type Context } from 'hono'
import { z } from 'zod'
import {
  CONTEXT_LIMIT_TIERS,
  REASONING_LEVELS,
} from '@feynman-learn-partner/contracts'
import type {
  CreateModelsInput,
  SaveConversationDefaultsInput,
  UpdateModelInput,
} from '@feynman-learn-partner/contracts'
import {
  settingsFor,
  SettingsError,
  type SettingsDeps,
} from '../../services/settings/settings'

const optionalText = z.string().trim().min(1).max(256)
const stageModel = z
  .strictObject({
    modelEntryId: z.string().trim().min(1).max(256),
    reasoningLevel: z.enum(REASONING_LEVELS).optional(),
  })
  .transform(({ modelEntryId, reasoningLevel }) => ({
    modelEntryId,
    ...(reasoningLevel && { reasoningLevel }),
  }))
const workflowModels = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('follow') }),
  z.strictObject({
    mode: z.literal('custom'),
    outline: stageModel,
    document: stageModel,
  }),
])
const createSchema = z.object({
  providerId: z.string().trim().min(1).max(128),
  providerName: z.string().trim().min(1).max(128),
  baseUrl: z.url().max(2048),
  apiKey: z.string().max(4096).optional(),
  models: z
    .array(
      z.object({
        modelId: z.string().trim().min(1).max(256),
        displayName: optionalText.optional(),
        contextWindow: z.number().int().positive().optional(),
        reasoningLevels: z
          .array(z.enum(REASONING_LEVELS))
          .max(REASONING_LEVELS.length)
          .optional(),
      }),
    )
    .min(1)
    .max(50),
})
const updateSchema = z.strictObject({
  displayName: optionalText.optional(),
  contextWindow: z.number().int().positive().nullable().optional(),
  apiKey: z.string().max(4096).optional(),
})

type Env = { Variables: { owner: Owner } }
export function mountSettings(
  app: Hono,
  requireOwner: (headers: Headers) => Promise<Owner>,
  deps: SettingsDeps,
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
  const version = (c: {
    req: { header(name: string): string | undefined }
  }) => {
    const match = /^"(\d+)"$/.exec(c.req.header('if-match') ?? '')
    if (!match) throw new SettingsError(400, 'If-Match version required')
    return Number(match[1])
  }
  const handler =
    (
      operation: (
        c: Context<Env>,
        store: ReturnType<typeof settingsFor>,
      ) => Promise<Response>,
    ) =>
    async (c: Context<Env>) => {
      try {
        return await operation(c, settingsFor(c.get('owner'), deps))
      } catch (error) {
        if (error instanceof SyntaxError || error instanceof z.ZodError)
          return c.json({ error: 'Invalid request' }, 400)
        if (error instanceof SettingsError)
          return c.json(
            { error: error.message, results: error.results },
            error.status as 400,
          )
        return c.json({ error: 'Internal server error' }, 500)
      }
    }
  const parse = <T>(schema: z.ZodType<T>, value: unknown): T => {
    const result = schema.safeParse(value)
    if (!result.success) throw new SettingsError(400, 'Invalid request')
    return result.data
  }
  routes.get(
    '/',
    handler(async (_c, store) => _c.json(await store.getSettings())),
  )
  routes.get(
    '/speech',
    handler(async (c, store) => c.json(await store.getSpeech())),
  )
  routes.put(
    '/speech',
    handler(async (c, store) =>
      c.json(
        await store.saveSpeech(
          version(c),
          await c.req.json(),
          c.req.raw.signal,
        ),
      ),
    ),
  )
  routes.post(
    '/models',
    handler(async (c, store) => {
      const body = parse(createSchema, await c.req.json())
      const input: CreateModelsInput = {
        providerId: body.providerId,
        providerName: body.providerName,
        baseUrl: body.baseUrl,
        ...(body.apiKey !== undefined && { apiKey: body.apiKey }),
        models: body.models.map(model => ({
          modelId: model.modelId,
          ...(model.displayName !== undefined && {
            displayName: model.displayName,
          }),
          ...(model.contextWindow !== undefined && {
            contextWindow: model.contextWindow,
          }),
          ...(model.reasoningLevels !== undefined && {
            reasoningLevels: model.reasoningLevels,
          }),
        })),
      }
      return c.json(await store.createModels(version(c), input), 200)
    }),
  )
  routes.put(
    '/models/:id',
    handler(async (c, store) => {
      const body = parse(updateSchema, await c.req.json())
      const input: UpdateModelInput = {
        ...(body.displayName !== undefined && {
          displayName: body.displayName,
        }),
        ...(body.contextWindow !== undefined && {
          contextWindow: body.contextWindow,
        }),
        ...(body.apiKey !== undefined && { apiKey: body.apiKey }),
      }
      return c.json(
        await store.updateModel(version(c), c.req.param('id')!, input),
      )
    }),
  )
  routes.delete(
    '/models/:id',
    handler(async (c, store) =>
      c.json(await store.deleteModel(version(c), c.req.param('id')!)),
    ),
  )
  routes.put(
    '/web-search',
    handler(async (c, store) =>
      c.json(
        await store.saveWebSearch(
          version(c),
          parse(z.object({ apiKey: z.string().max(4096) }), await c.req.json())
            .apiKey,
        ),
      ),
    ),
  )
  routes.put(
    '/workflow-models',
    handler(async (c, store) =>
      c.json(
        await store.saveWorkflowModels(
          version(c),
          parse(workflowModels, await c.req.json()),
        ),
      ),
    ),
  )
  routes.put(
    '/conversation-defaults',
    handler(async (c, store) => {
      const body = parse(
        z.object({
          modelEntryId: z.string().min(1),
          reasoningLevel: z.enum(REASONING_LEVELS).optional(),
          contextUsageLimit: z
            .literal(CONTEXT_LIMIT_TIERS)
            .nullable()
            .optional(),
        }),
        await c.req.json(),
      )
      const input: SaveConversationDefaultsInput = {
        modelEntryId: body.modelEntryId,
        ...(body.reasoningLevel !== undefined && {
          reasoningLevel: body.reasoningLevel,
        }),
        ...(body.contextUsageLimit !== undefined && {
          contextUsageLimit: body.contextUsageLimit,
        }),
      }
      return c.json(await store.saveConversationDefaults(version(c), input))
    }),
  )
  app.route('/settings', routes)
}
