import { and, eq } from 'drizzle-orm'
import {
  modelConnections,
  modelEntries,
  speechSettings,
  userSettings,
  webSearchSettings,
} from '../../db/schema'
import {
  manageServiceInput,
  sharedSource,
  type ManageServiceInput,
  type ConnectServicesResult,
  type ServiceResult,
} from '../../schemas/settings'
import { SettingsError } from './settings-types'
import {
  bindBailianCredential,
  resolveBailianCredential,
  openServiceKey,
} from './bailian-credentials'
import { testSpeechConnection } from '../speech'
import { speechConfig, writeSpeechSettings } from './speech'
import {
  searchRecord,
  searchScope,
  writeSearchSettings,
} from './search-settings'
import {
  checkModel,
  checkSearch,
  runProbes,
  providerSearch,
  sharedKey,
  sealedKey,
  outcome,
  type ServiceContext,
} from './ai-services'

function invalid(): never {
  throw new SettingsError(400, 'Invalid service target or credentials')
}
function status(result: ServiceResult) {
  return {
    status: result.status === 'saved' ? 'connected' : 'error',
    lastTestedAt: new Date(),
    lastError: result.errorCode ?? null,
  }
}
async function manageModels(
  ctx: ServiceContext,
  input: Extract<ManageServiceInput, { service: 'models' }>,
) {
  const { db, userId, credentials, signal, current } = ctx
  const { connectionId: id } = input
  const where = and(
    eq(modelConnections.userId, userId),
    eq(modelConnections.id, id),
  )
  const [row] = await db.select().from(modelConnections).where(where)
  const models = current.models.filter(m => m.connectionId === id)
  if (!row || !models.length) invalid()
  const previous = await openServiceKey(
    db,
    credentials,
    { userId, id, purpose: 'model' },
    row,
  )
  if (input.action === 'replace') {
    if (
      input.confirmedModelIds.length !== models.length ||
      !models.every(m => input.confirmedModelIds.includes(m.modelId))
    )
      throw new SettingsError(409, 'Confirm all models on this connection')
    if (row.providerId === 'bailian' && /^sk-sp-/i.test(input.apiKey)) invalid()
  }
  const key = input.action === 'replace' ? input.apiKey : previous
  const results = await runProbes(
    models.map(m => () => checkModel(ctx, key, row.baseUrl, m.modelId)),
    signal,
  )
  if (input.action === 'replace' && results.some(r => r.status === 'failed')) {
    return {
      settings: current,
      results: results.map(r =>
        r.status === 'failed' ? r : { ...r, status: 'skipped' as const },
      ),
    }
  }
  const settings = await ctx.commit(async tx => {
    signal.throwIfAborted()
    if (input.action === 'replace') {
      let values
      if (row.bailianCredentialId) {
        const { workspaceId } = await resolveBailianCredential(tx, ctx, {
          connectionId: row.bailianCredentialId,
        })
        values = sharedKey(
          await bindBailianCredential(tx, ctx, { apiKey: key, workspaceId }),
        )
      } else values = sealedKey(ctx, 'model', id, key)
      await tx.update(modelConnections).set(values).where(where)
    }
    for (const r of results) {
      await tx
        .update(modelEntries)
        .set(status(r))
        .where(
          and(
            eq(modelEntries.userId, userId),
            eq(modelEntries.connectionId, id),
            eq(modelEntries.modelId, r.modelId),
          ),
        )
    }
    signal.throwIfAborted()
  })
  return { settings, results }
}

export async function manage(
  ctx: ServiceContext,
  raw: ManageServiceInput,
): Promise<ConnectServicesResult> {
  const parsed = manageServiceInput.safeParse(raw)
  if (!parsed.success) invalid()
  const input = parsed.data
  if (input.service === 'models') return manageModels(ctx, input)
  const { action, service, provider } = input
  const { userId, credentials, db, signal, current } = ctx
  if (service === 'speech' && provider === 'deepseek') invalid()
  const voiceWhere = and(
    eq(speechSettings.userId, userId),
    eq(speechSettings.provider, provider === 'deepseek' ? 'bailian' : provider),
  )
  const voice =
    service === 'speech'
      ? (await db.select().from(speechSettings).where(voiceWhere))[0]
      : undefined
  const search =
    service === 'webSearch'
      ? await searchRecord(db, userId, provider)
      : undefined
  const row = voice ?? search
  if (action === 'add' && row)
    return {
      settings: current,
      results: [{ service, status: 'skipped', autoSelected: false }],
    }
  if (action !== 'add' && !row) invalid()
  const source = 'credential' in input ? input.credential : undefined
  if (
    source &&
    provider !== 'bailian' &&
    ('workspaceId' in source || 'connectionId' in source)
  )
    invalid()
  if (
    source &&
    provider === 'bailian' &&
    !('workspaceId' in source || 'connectionId' in source)
  )
    invalid()
  const shared =
    source && ('workspaceId' in source || 'connectionId' in source)
      ? await resolveBailianCredential(db, ctx, sharedSource.parse(source))
      : row?.bailianCredentialId
        ? await resolveBailianCredential(
            db,
            ctx,
            { connectionId: row.bailianCredentialId },
            voice?.workspaceId ?? undefined,
          )
        : null
  const scope =
    service === 'speech'
      ? { userId, purpose: 'speech' as const, id: provider }
      : searchScope(userId, provider)
  const key =
    shared?.apiKey ??
    (source && 'apiKey' in source
      ? source.apiKey
      : row
        ? await openServiceKey(db, credentials, scope, row)
        : invalid())
  const workspaceId = shared?.workspaceId ?? voice?.workspaceId
  const config =
    service === 'speech' && provider !== 'deepseek'
      ? speechConfig(provider, key, workspaceId)
      : null
  const result = config
    ? outcome(
        service,
        await testSpeechConnection(config, signal, ctx.openSpeech),
      )
    : await checkSearch(
        providerSearch(provider, key, workspaceId ?? undefined, ctx.fetchImpl),
        signal,
      )
  signal.throwIfAborted()
  const results = [result]
  if (result.status === 'failed' && action !== 'retest')
    return { settings: current, results }
  const settings = await ctx.commit(async tx => {
    signal.throwIfAborted()
    if (!source) {
      if (config)
        await tx.update(speechSettings).set(status(result)).where(voiceWhere)
      else
        await tx
          .update(webSearchSettings)
          .set(status(result))
          .where(
            and(
              eq(webSearchSettings.userId, userId),
              eq(webSearchSettings.provider, provider),
            ),
          )
      if (action === 'switch')
        await tx
          .update(userSettings)
          .set(
            config
              ? { activeSpeechProvider: config.provider }
              : { activeWebSearchProvider: provider },
          )
          .where(eq(userSettings.userId, userId))
    } else {
      const ref = shared ? await bindBailianCredential(tx, ctx, shared) : null
      const [own] = await tx
        .select()
        .from(userSettings)
        .where(eq(userSettings.userId, userId))
      if (config) {
        result.autoSelected = !own?.activeSpeechProvider
        await writeSpeechSettings(
          tx,
          credentials,
          userId,
          { ...config, bailianCredentialId: ref },
          result.autoSelected,
        )
      } else {
        result.autoSelected = !own?.activeWebSearchProvider
        await writeSearchSettings(
          tx,
          userId,
          {
            provider,
            ...status(result),
            ...(ref ? sharedKey(ref) : sealedKey(ctx, 'search', scope.id, key)),
          },
          false,
        )
      }
    }
    signal.throwIfAborted()
  })
  return { settings, results }
}
