import { randomUUID } from 'node:crypto'
import { and, eq, isNull } from 'drizzle-orm'
import {
  modelConnections,
  modelEntries,
  userSettings,
  type SearchProvider,
} from '../../db/schema'
import {
  connectServicesInput,
  type ConnectServicesInput,
  type ConnectServicesResult,
  type ServiceResult,
} from '../../schemas/settings'
import type { SettingsDeps, View, Tx } from './settings'
import { createVolcengineSearchClient } from '../../mastra/tools/volcengine-search'
import {
  getAiServicePresets,
  modelBaseUrl,
  enabledPlatforms,
} from './ai-service-model-presets'
import {
  resolveBailianCredential,
  bindBailianCredential,
  openServiceKey,
} from './bailian-credentials'
import { SettingsError } from './settings-types'
import { probeSearch, testModelConnections } from './model-connection-tester'
import { testSpeechConnection } from '../speech'
import { speechConfig, readSpeechSettings, writeSpeechSettings } from './speech'
import {
  readSearchSettings,
  writeSearchSettings,
  searchScope,
} from './search-settings'
import { createBailianSearchClient } from '../../mastra/tools/bailian-search'
import { createDeepSeekClient } from '../../mastra/tools/deepseek-client'
import type { SearchClient } from '../../mastra/tools/search-client'

export type ServiceContext = SettingsDeps & {
  userId: string
  current: View
  signal: AbortSignal
  commit: (work: (tx: Tx) => Promise<void>) => Promise<View>
  defaults: (
    row: typeof modelEntries.$inferSelect,
  ) => Partial<typeof userSettings.$inferInsert>
}
export async function runProbes<T>(
  jobs: Array<() => Promise<T>>,
  signal: AbortSignal,
) {
  let next = 0
  const results: T[] = []
  async function worker() {
    while (next < jobs.length) {
      signal.throwIfAborted()
      const i = next++
      results[i] = await jobs[i]!()
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, jobs.length) }, worker))
  signal.throwIfAborted()
  return results
}

export function providerSearch(
  provider: SearchProvider,
  apiKey: string,
  workspaceId?: string,
  fetchImpl: typeof fetch = fetch,
  maxRetries?: number,
): SearchClient {
  if (provider === 'volcengine')
    return createVolcengineSearchClient({ apiKey, fetchImpl })
  if (provider === 'deepseek')
    return createDeepSeekClient({
      apiKey,
      fetchImpl,
      ...(maxRetries !== undefined && { maxRetries }),
    })
  if (provider === 'bailian' && workspaceId)
    return createBailianSearchClient({ apiKey, workspaceId, fetchImpl })
  throw new SettingsError(400, 'Unsupported search provider')
}
export function outcome(
  service: ServiceResult['service'],
  errorCode?: string,
): ServiceResult {
  return {
    service,
    autoSelected: false,
    status: errorCode ? 'failed' : 'saved',
    ...(errorCode ? { errorCode } : {}),
  }
}
export async function checkSearch(client: SearchClient, signal: AbortSignal) {
  const steps = await probeSearch(client, signal)
  const failed = [steps.search, steps.fetch].find(step => !step.ok)
  return { ...outcome('webSearch', failed?.errorCode), steps }
}
export async function checkModel(
  ctx: ServiceContext,
  apiKey: string,
  baseUrl: string,
  modelId: string,
) {
  try {
    const input = {
      apiKey,
      models: [{ modelId, baseUrl }],
      signal: ctx.signal,
      validateCompletion: true,
    }
    const [result] = await (ctx.modelTester
      ? ctx.modelTester(input)
      : testModelConnections(input, ctx.fetchImpl))
    if (result?.success && result.modelId === modelId)
      return { ...outcome('models'), modelId }
  } catch {
    /* 厂商响应和传输异常不进入结果。 */
  }
  return { ...outcome('models', 'model_unavailable'), modelId }
}
export function sealedKey(
  ctx: ServiceContext,
  purpose: 'model' | 'search',
  id: string,
  apiKey: string,
) {
  const encryptedApiKey = ctx.credentials.seal(
    { userId: ctx.userId, purpose, id },
    apiKey,
  )
  return {
    encryptedApiKey,
    nonce: JSON.parse(encryptedApiKey).nonce as string,
    bailianCredentialId: null,
  }
}
export const sharedKey = (id: string) => ({
  bailianCredentialId: id,
  encryptedApiKey: null,
  nonce: null,
})
export async function connect(
  ctx: ServiceContext,
  raw: ConnectServicesInput,
): Promise<ConnectServicesResult> {
  const parsed = connectServicesInput.safeParse(raw)
  if (!parsed.success) throw new SettingsError(400, 'Invalid service request')
  const input = parsed.data
  const { provider, modelIds } = input
  const { current, userId, db, credentials, signal } = ctx
  const preset = getAiServicePresets(enabledPlatforms).find(
    p => p.id === provider,
  )
  if (!preset || modelIds.some(id => !preset.models.some(m => m.id === id)))
    throw new SettingsError(400, 'Unknown platform or model')
  const selected = preset.models.filter(m => modelIds.includes(m.id))
  const shared =
    input.provider === 'bailian'
      ? await resolveBailianCredential(db, ctx, input.credentials.shared)
      : null
  const own = input.provider === 'volcengine' ? input.credentials : null
  const baseUrl = modelBaseUrl(provider, shared?.workspaceId)
  const [connection] = await db
    .select()
    .from(modelConnections)
    .where(
      and(
        eq(modelConnections.userId, userId),
        eq(modelConnections.providerId, provider),
        eq(modelConnections.baseUrl, baseUrl),
      ),
    )
  const connectionId = connection?.id ?? randomUUID()
  const speech = await readSpeechSettings(db, userId)
  const search = await readSearchSettings(db, userId)
  const jobs: Array<() => Promise<ServiceResult>> = []
  const skip = (service: ServiceResult['service'], modelId?: string) =>
    jobs.push(async () => ({
      service,
      status: 'skipped',
      autoSelected: false,
      ...(modelId ? { modelId } : {}),
    }))
  const modelSource = own?.models
  if (
    modelSource &&
    'connectionId' in modelSource &&
    connection?.id !== modelSource.connectionId
  )
    throw new SettingsError(400, 'Invalid connection')
  const previous =
    connection && selected.length
      ? await openServiceKey(
          db,
          credentials,
          { userId, id: connectionId, purpose: 'model' },
          connection,
        )
      : null
  const modelKey =
    shared?.apiKey ??
    (modelSource && 'apiKey' in modelSource ? modelSource.apiKey : previous)
  for (const m of selected) {
    if (
      current.models.some(
        entry => entry.connectionId === connectionId && entry.modelId === m.id,
      )
    ) {
      skip('models', m.id)
      continue
    }
    if (!modelKey) throw new SettingsError(400, 'Missing model credentials')
    if (previous && previous !== modelKey)
      jobs.push(async () => ({
        ...outcome('models', 'replace_confirmation_required'),
        modelId: m.id,
      }))
    else jobs.push(() => checkModel(ctx, modelKey, baseUrl, m.id))
  }
  const storedSpeech = speech.providers.some(
    p => p.provider === provider && p.configured,
  )
  const storedSearch = search.providers.some(p => p.provider === provider)
  if (
    (own?.speech && 'connectionId' in own.speech && !storedSpeech) ||
    (own?.webSearch && 'connectionId' in own.webSearch && !storedSearch)
  )
    throw new SettingsError(400, 'Invalid service connection')
  const voiceKey =
    shared?.apiKey ??
    (own?.speech && 'apiKey' in own.speech ? own.speech.apiKey : undefined)
  const voice =
    input.speech && voiceKey
      ? speechConfig(provider, voiceKey, shared?.workspaceId)
      : null
  if (input.speech && storedSpeech) skip('speech')
  else if (voice) {
    jobs.push(async () =>
      outcome(
        'speech',
        await testSpeechConnection(voice, signal, ctx.openSpeech),
      ),
    )
  }
  const searchKey =
    shared?.apiKey ??
    (own?.webSearch && 'apiKey' in own.webSearch
      ? own.webSearch.apiKey
      : undefined)
  if (input.webSearch && storedSearch) skip('webSearch')
  else if (input.webSearch && searchKey) {
    jobs.push(() =>
      checkSearch(
        providerSearch(provider, searchKey, shared?.workspaceId, ctx.fetchImpl),
        signal,
      ),
    )
  }
  const results = await runProbes(jobs, signal)
  const passed = results.filter(r => r.status === 'saved')
  if (!passed.length) return { settings: current, results }
  const settings = await ctx.commit(async tx => {
    signal.throwIfAborted()
    const ref = shared ? await bindBailianCredential(tx, ctx, shared) : null
    const platform = {
      userId,
      providerId: provider,
      providerName: preset.displayName,
      baseUrl,
    }
    let insertConnection = !connection
    let setDefault = !current.conversationDefaults.modelEntryId
    for (const r of passed) {
      if (r.service === 'models' && modelKey) {
        if (insertConnection) {
          await tx.insert(modelConnections).values({
            ...platform,
            id: connectionId,
            ...(ref
              ? sharedKey(ref)
              : sealedKey(ctx, 'model', connectionId, modelKey)),
          })
          insertConnection = false
        }
        const m = selected.find(item => item.id === r.modelId)!
        const [entry] = await tx
          .insert(modelEntries)
          .values({
            ...platform,
            id: randomUUID(),
            connectionId,
            modelId: m.id,
            displayName: m.displayName,
            contextWindow: m.contextWindow,
            reasoningLevels: JSON.stringify(m.reasoningLevels ?? []),
            status: 'connected',
            lastTestedAt: new Date(),
          })
          .returning()
        if (entry && setDefault) {
          const changed = await tx
            .update(userSettings)
            .set(ctx.defaults(entry))
            .where(
              and(
                eq(userSettings.userId, userId),
                isNull(userSettings.defaultModelEntryId),
              ),
            )
            .returning({ id: userSettings.userId })
          r.autoSelected = !!changed.length
          setDefault = false
        }
      } else if (r.service === 'speech' && voice) {
        r.autoSelected =
          !speech.active || !speech.providers.some(p => p.configured)
        await writeSpeechSettings(
          tx,
          credentials,
          userId,
          { ...voice, bailianCredentialId: ref },
          r.autoSelected,
        )
      } else if (r.service === 'webSearch' && searchKey) {
        r.autoSelected = !search.active || !search.providers.length
        await writeSearchSettings(
          tx,
          userId,
          {
            provider,
            status: 'connected',
            lastTestedAt: new Date(),
            lastError: null,
            ...(ref
              ? sharedKey(ref)
              : sealedKey(
                  ctx,
                  'search',
                  searchScope(userId, provider).id,
                  searchKey,
                )),
          },
          false,
        )
      }
    }
    signal.throwIfAborted()
  })
  return { settings, results }
}
