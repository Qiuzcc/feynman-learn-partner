import { manage } from './service-selection'
import type { ManageServiceInput } from '../../schemas/settings'
import type { SearchClient } from '../../mastra/tools/search-client'
import { connect, providerSearch, type ServiceContext } from './ai-services'
import { resolveBailianCredential } from './bailian-credentials'
import type { ConnectServicesInput } from '../../schemas/settings'
import { openServiceKey, cleanUnusedCredentials } from './bailian-credentials'
import {
  readSearchSettings,
  searchRecord,
  searchScope,
  writeSearchSettings,
} from './search-settings'
import type { SaveSpeechInput } from '../../schemas/settings'
import { randomUUID } from 'node:crypto'
import { and, eq, isNull, notInArray, or } from 'drizzle-orm'
import type { ReasoningLevel } from '@feynman-learn-partner/contracts'
import type {
  CreateModelsInput,
  ModelEntry,
  ModelTestResult,
  SaveConversationDefaultsInput,
  SettingsResponse,
  SpeechSettingsResponse,
  SettingsSnapshot,
  UpdateModelInput,
  WorkflowModels,
} from '../../schemas/settings'
import {
  modelConnections,
  modelEntries,
  knowledgeRuns,
  bailianCredentials,
  speechSettings,
  webSearchSettings,
  userSettings,
} from '../../db/schema'
import { modelReasoning, PROVIDER_PRESETS } from './provider-presets'
import {
  testModelConnections,
  testWebSearchConnection,
  type ModelTestInput,
} from './model-connection-tester'
import { testSpeechConnection, type openSpeech } from '../speech'
import {
  prepareSpeechSettings,
  readSpeechSettings,
  writeSpeechSettings,
} from './speech'
import type { BackendPools } from '../../db/pools'
import { createCredentials, type Scope } from './credentials'
import {
  SettingsError,
  DEFAULT_CONTEXT_LIMIT,
  getAvailableContextLimits,
  type ConversationRuntimeConfig,
} from './settings-types'

export type Ref = { modelEntryId: string; connectionId: string }
export type View = SettingsResponse
export type Tx = Parameters<Parameters<BackendPools['db']['transaction']>[0]>[0]
export type SettingsDeps = {
  fetchImpl?: typeof fetch | undefined
  db: BackendPools['db']
  credentials: ReturnType<typeof createCredentials>
  modelTester?:
    ((input: ModelTestInput) => Promise<ModelTestResult[]>) | undefined
  openSpeech?: typeof openSpeech | undefined
  webSearchTester?: ((key: string) => Promise<void>) | undefined
}
export { SettingsError } from './settings-types'

function initialDefaults(entry: ModelEntry) {
  const limits = getAvailableContextLimits(entry.contextWindow ?? null)
  return {
    defaultModelEntryId: entry.id,
    defaultReasoningLevel: entry.defaultReasoningLevel ?? null,
    contextUsageLimit: limits.includes(DEFAULT_CONTEXT_LIMIT)
      ? DEFAULT_CONTEXT_LIMIT
      : null,
  }
}

function supportsLevel(levels: ReasoningLevel[], level?: ReasoningLevel) {
  return level ? levels.includes(level) : levels.length === 0
}

function normalizeUrl(url: string) {
  return new URL(url).href.replace(/\/$/, '')
}
function model(row: typeof modelEntries.$inferSelect): ModelEntry {
  return {
    id: row.id,
    connectionId: row.connectionId,
    providerId: row.providerId,
    providerName: row.providerName,
    baseUrl: row.baseUrl,
    modelId: row.modelId,
    ...(row.displayName && { displayName: row.displayName }),
    ...(row.contextWindow !== null && { contextWindow: row.contextWindow }),
    ...modelReasoning(
      row.providerId,
      row.modelId,
      JSON.parse(row.reasoningLevels),
    ),
    status: row.status as ModelEntry['status'],
    ...(row.lastTestedAt && { lastTestedAt: row.lastTestedAt.toISOString() }),
    ...(row.lastError && { lastError: row.lastError }),
  }
}

export class SettingsStore {
  constructor(
    readonly owner: { userId: string },
    private readonly deps: SettingsDeps,
  ) {}
  private async serviceContext(
    version: number,
    signal: AbortSignal,
  ): Promise<ServiceContext> {
    signal.throwIfAborted()
    const current = await this.getSettings()
    if (current.version !== version)
      throw new SettingsError(409, 'Settings version conflict')
    return {
      ...this.deps,
      userId: this.owner.userId,
      current,
      signal,
      defaults: row => initialDefaults(model(row)),
      commit: work => this.transaction(version, work),
    }
  }
  async manageService(
    version: number,
    input: ManageServiceInput,
    signal: AbortSignal,
  ) {
    return manage(await this.serviceContext(version, signal), input)
  }
  async connectServices(
    version: number,
    input: ConnectServicesInput,
    signal: AbortSignal,
  ) {
    return connect(await this.serviceContext(version, signal), input)
  }
  private scope(id: string, purpose: Scope['purpose'] = 'model'): Scope {
    return { userId: this.owner.userId, purpose, id }
  }
  private async snapshot(tx?: Tx): Promise<View> {
    if (!tx)
      return this.deps.db.transaction(t => this.snapshot(t), {
        isolationLevel: 'repeatable read',
        accessMode: 'read only',
      })
    const settings = await tx
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, this.owner.userId))
      .limit(1)
    const s = settings[0]
    const models = await tx
      .select()
      .from(modelEntries)
      .where(eq(modelEntries.userId, this.owner.userId))
      .orderBy(modelEntries.createdAt, modelEntries.id)
    const connections = await tx
      .select()
      .from(modelConnections)
      .where(eq(modelConnections.userId, this.owner.userId))
      .orderBy(modelConnections.createdAt, modelConnections.id)
    const { userId } = this.owner
    const reusableConnections: View['reusableConnections'] = []
    const [voice] = await tx
      .select({
        id: speechSettings.bailianCredentialId,
        workspaceId: speechSettings.workspaceId,
      })
      .from(speechSettings)
      .where(
        and(
          eq(speechSettings.userId, userId),
          eq(speechSettings.provider, 'bailian'),
        ),
      )
    const [web] = await tx
      .select({ id: webSearchSettings.bailianCredentialId })
      .from(webSearchSettings)
      .where(
        and(
          eq(webSearchSettings.userId, userId),
          eq(webSearchSettings.provider, 'bailian'),
        ),
      )
    if (voice?.workspaceId && !voice.id)
      reusableConnections.push({
        connectionId: 'speech:bailian',
        provider: 'bailian',
        workspaceId: voice.workspaceId,
        services: ['speech'],
      })
    for (const { id, workspaceId } of await tx
      .select({
        id: bailianCredentials.id,
        workspaceId: bailianCredentials.workspaceId,
      })
      .from(bailianCredentials)
      .where(eq(bailianCredentials.userId, userId))
      .orderBy(bailianCredentials.createdAt)) {
      const services: View['reusableConnections'][number]['services'] = []
      if (connections.some(c => c.bailianCredentialId === id))
        services.push('models')
      if (voice?.id === id) services.push('speech')
      if (web?.id === id) services.push('webSearch')
      if (services.length)
        reusableConnections.push({
          connectionId: id,
          provider: 'bailian',
          workspaceId,
          services,
        })
    }
    const legacy = await searchRecord(tx, this.owner.userId, 'deepseek')
    const snapshot: SettingsSnapshot = {
      workflowModels: s?.workflowModels ?? { mode: 'follow' },
      models: models.map(row => model(row)),
      connections: connections.map(row => ({
        id: row.id,
        providerId: row.providerId,
        providerName: row.providerName,
        baseUrl: row.baseUrl,
        apiKeyConfigured: true,
      })),
      webSearch: {
        provider: 'deepseek',
        apiKeyConfigured: Boolean(legacy),
        status: (legacy?.status ??
          'untested') as SettingsSnapshot['webSearch']['status'],
        ...(legacy?.lastTestedAt && {
          lastTestedAt: legacy.lastTestedAt.toISOString(),
        }),
        ...(legacy?.lastError && { lastError: legacy.lastError }),
      },
      conversationDefaults: {
        modelEntryId: s?.defaultModelEntryId ?? null,
        reasoningLevel: s?.defaultReasoningLevel ?? null,
        contextUsageLimit: s?.contextUsageLimit ?? null,
      },
    }
    return {
      ...snapshot,
      reusableConnections,
      searchSettings: await readSearchSettings(tx, userId),
      speechSettings: await readSpeechSettings(tx, userId),
      providerPresets: PROVIDER_PRESETS,
      version: s?.version ?? 0,
    }
  }
  async getSettings(): Promise<View> {
    await this.deps.db
      .insert(userSettings)
      .values({ userId: this.owner.userId })
      .onConflictDoNothing()
    const view = await this.snapshot()
    if (view.conversationDefaults.modelEntryId) return view
    // 旧版只保存了模型。按已有排序补齐默认值，避免覆盖并发提交的手动选择。
    const first = view.models.find(entry => entry.status === 'connected')
    if (!first) return view
    await this.deps.db
      .update(userSettings)
      .set({ ...initialDefaults(first), version: view.version + 1 })
      .where(
        and(
          eq(userSettings.userId, this.owner.userId),
          eq(userSettings.version, view.version),
          isNull(userSettings.defaultModelEntryId),
        ),
      )
    return this.snapshot()
  }
  private async transaction(
    version: number,
    work: (tx: Tx) => Promise<void>,
  ): Promise<View> {
    await this.getSettings()
    return this.versionedChange(version, async tx => {
      await work(tx)
      return this.snapshot(tx)
    })
  }

  private async versionedChange<T>(
    version: number,
    work: (tx: Tx) => Promise<T>,
  ): Promise<T> {
    return this.deps.db.transaction(async tx => {
      if (version === 0) {
        await tx
          .insert(userSettings)
          .values({ userId: this.owner.userId })
          .onConflictDoNothing()
      }
      const updated = await tx
        .update(userSettings)
        .set({ version: version + 1 })
        .where(
          and(
            eq(userSettings.userId, this.owner.userId),
            eq(userSettings.version, version),
          ),
        )
        .returning({ id: userSettings.userId })
      if (!updated.length)
        throw new SettingsError(409, 'Settings version conflict')
      const result = await work(tx)
      await cleanUnusedCredentials(tx, this.owner.userId)
      return result
    })
  }

  getSpeech(): Promise<SpeechSettingsResponse> {
    return readSpeechSettings(this.deps.db, this.owner.userId)
  }

  async saveSpeech(
    version: number,
    parsed: SaveSpeechInput,
    signal: AbortSignal,
  ): Promise<SpeechSettingsResponse> {
    const { userId } = this.owner
    const { db, credentials, openSpeech } = this.deps
    const { bailianCredentialId, ...config } = await prepareSpeechSettings(
      db,
      credentials,
      userId,
      version,
      parsed,
    )
    const failure = await testSpeechConnection(config, signal, openSpeech)
    signal.throwIfAborted()
    if (failure) {
      const status = {
        auth: 422,
        provider: 422,
        timeout: 504,
        network: 502,
        protocol: 502,
      }
      throw new SettingsError(status[failure], `speech_${failure}`)
    }
    // 验证期间不持有数据库锁。提交时再次比较版本，仅写入已验证的配置。
    return this.versionedChange(version, async tx => {
      signal.throwIfAborted()
      await writeSpeechSettings(tx, credentials, userId, {
        ...config,
        bailianCredentialId,
      })
      return readSpeechSettings(tx, userId)
    })
  }

  private async secret(id: string) {
    const rows = await this.deps.db
      .select()
      .from(modelConnections)
      .where(
        and(
          eq(modelConnections.id, id),
          eq(modelConnections.credentialSource, 'personal'),
          eq(modelConnections.userId, this.owner.userId),
        ),
      )
      .limit(1)
    if (!rows[0]) throw new SettingsError(404, 'Model not found')
    return {
      row: rows[0],
      key: await openServiceKey(
        this.deps.db,
        this.deps.credentials,
        this.scope(id),
        rows[0],
      ),
    }
  }
  async runtimeModel(
    ref: Ref,
    requiredLevel?: ReasoningLevel,
  ): Promise<{ config: ConversationRuntimeConfig; apiKey: string }> {
    const rows = await this.deps.db
      .select()
      .from(modelEntries)
      .where(
        and(
          eq(modelEntries.id, ref.modelEntryId),
          eq(modelEntries.connectionId, ref.connectionId),
          eq(modelEntries.userId, this.owner.userId),
        ),
      )
      .limit(1)
    const row = rows[0]
    if (!row) throw new SettingsError(409, 'Model reference is no longer valid')
    if (requiredLevel && !model(row).reasoningLevels.includes(requiredLevel)) {
      throw new SettingsError(
        409,
        '当前模型已不支持所选思考强度，请重新选择后再生成。',
      )
    }
    const { key, row: connection } = await this.secret(ref.connectionId)
    if (
      row.providerId !== connection.providerId ||
      row.baseUrl !== connection.baseUrl
    )
      throw new SettingsError(
        409,
        'Model connection does not match its endpoint',
      )
    return {
      config: {
        modelEntryId: row.id,
        connectionId: row.connectionId,
        providerId: row.providerId,
        providerName: row.providerName,
        baseUrl: row.baseUrl,
        modelId: row.modelId,
        contextUsageLimit: null,
      },
      apiKey: key,
    }
  }
  async searchClient(
    fetchImpl: typeof fetch = fetch,
  ): Promise<SearchClient | null> {
    const { db } = this.deps
    const [row] = await db
      .select({ active: userSettings.activeWebSearchProvider })
      .from(userSettings)
      .where(eq(userSettings.userId, this.owner.userId))
    if (!row?.active) return null
    const userId = this.owner.userId
    const value = await searchRecord(db, userId, row.active)
    if (!value) throw new SettingsError(409, 'Web search unavailable')
    const shared = value.bailianCredentialId
      ? await resolveBailianCredential(
          db,
          { userId, credentials: this.deps.credentials },
          { connectionId: value.bailianCredentialId },
        )
      : null
    const key =
      shared?.apiKey ??
      (await openServiceKey(
        db,
        this.deps.credentials,
        searchScope(userId, row.active),
        value,
      ))
    return providerSearch(row.active, key, shared?.workspaceId, fetchImpl)
  }
  async webSearchApiKey(): Promise<string | null> {
    const row = await searchRecord(this.deps.db, this.owner.userId, 'deepseek')
    return row
      ? openServiceKey(
          this.deps.db,
          this.deps.credentials,
          searchScope(this.owner.userId, 'deepseek'),
          row,
        )
      : null
  }
  private async test(apiKey: string, input: ModelTestInput) {
    const results = await (this.deps.modelTester ?? testModelConnections)(input)
    const sanitized: ModelTestResult[] = results.map(result =>
      result.success
        ? { modelId: result.modelId, success: true }
        : {
            modelId: result.modelId,
            success: false,
            error: result.error.split(apiKey).join('[redacted]').slice(0, 500),
          },
    )
    const failed = sanitized.find(result => !result.success)
    if (failed) throw new SettingsError(502, failed.error, sanitized)
    return sanitized
  }
  async createModels(version: number, input: CreateModelsInput): Promise<View> {
    if (['bailian', 'volcengine'].includes(input.providerId))
      throw new SettingsError(400, 'Use AI service setup')
    if (
      input.providerId === 'custom' &&
      input.models.some(model => model.reasoningLevels?.length)
    )
      throw new SettingsError(
        400,
        'Custom models do not support reasoning levels',
      )
    if (!input.models.length)
      throw new SettingsError(400, 'At least one model is required')
    const current = await this.getSettings()
    const existing = current.connections.find(
      connection =>
        connection.providerId === input.providerId &&
        normalizeUrl(connection.baseUrl) === normalizeUrl(input.baseUrl),
    )
    const apiKey = input.apiKey?.trim()
      ? input.apiKey
      : existing
        ? (await this.secret(existing.id)).key
        : ''
    if (!apiKey) throw new SettingsError(400, 'API key is required')
    const all =
      existing && input.apiKey?.trim()
        ? [
            ...current.models.filter(
              model => model.connectionId === existing.id,
            ),
            ...input.models,
          ]
        : input.models
    const results = await this.test(apiKey, {
      apiKey,
      models: [
        ...new Map(
          all.map(model => [
            model.modelId,
            { modelId: model.modelId, baseUrl: input.baseUrl },
          ]),
        ).values(),
      ],
    })
    const connectionId = existing?.id ?? randomUUID()
    const sealed = this.deps.credentials.seal(this.scope(connectionId), apiKey)
    const nonce = JSON.parse(sealed).nonce as string
    return this.transaction(version, async tx => {
      const conflict = await tx
        .select({ id: modelConnections.id })
        .from(modelConnections)
        .where(
          and(
            eq(modelConnections.userId, this.owner.userId),
            eq(modelConnections.providerId, input.providerId),
            eq(modelConnections.baseUrl, normalizeUrl(input.baseUrl)),
          ),
        )
        .limit(1)
      if (conflict.length && conflict[0]!.id !== connectionId)
        throw new SettingsError(409, 'Connection conflict')
      await tx
        .insert(modelConnections)
        .values({
          id: connectionId,
          userId: this.owner.userId,
          providerId: input.providerId,
          providerName: input.providerName,
          baseUrl: normalizeUrl(input.baseUrl),
          encryptedApiKey: sealed,
          nonce,
        })
        .onConflictDoUpdate({
          target: modelConnections.id,
          set: { encryptedApiKey: sealed, nonce },
        })
      const passed = new Set(
        results.filter(result => result.success).map(result => result.modelId),
      )
      let firstAdded: ModelEntry | undefined
      for (const item of input.models.filter(item =>
        passed.has(item.modelId),
      )) {
        const [added] = await tx
          .insert(modelEntries)
          .values({
            id: randomUUID(),
            userId: this.owner.userId,
            connectionId,
            providerId: input.providerId,
            providerName: input.providerName,
            baseUrl: normalizeUrl(input.baseUrl),
            modelId: item.modelId,
            displayName: item.displayName,
            contextWindow: item.contextWindow,
            reasoningLevels: JSON.stringify(
              modelReasoning(
                input.providerId,
                item.modelId,
                item.reasoningLevels ?? [],
              ).reasoningLevels,
            ),
            status: 'connected',
            lastTestedAt: new Date(),
          })
          .onConflictDoNothing()
          .returning()
        if (added && !firstAdded) firstAdded = model(added)
      }
      if (firstAdded && !current.conversationDefaults.modelEntryId) {
        await tx
          .update(userSettings)
          .set(initialDefaults(firstAdded))
          .where(
            and(
              eq(userSettings.userId, this.owner.userId),
              isNull(userSettings.defaultModelEntryId),
            ),
          )
      }
    })
  }
  async updateModel(
    version: number,
    id: string,
    input: UpdateModelInput,
  ): Promise<View> {
    const current = await this.getSettings()
    const target = current.models.find(model => model.id === id)
    if (!target) throw new SettingsError(404, 'Model not found')
    const { key, row } = await this.secret(target.connectionId)
    if (
      ['bailian', 'volcengine'].includes(row.providerId) &&
      input.apiKey?.trim()
    )
      throw new SettingsError(400, 'Confirm service key replacement')
    const apiKey = input.apiKey?.trim() ? input.apiKey : key
    await this.test(apiKey, {
      apiKey,
      models: current.models
        .filter(model => model.connectionId === target.connectionId)
        .map(model => ({ modelId: model.modelId, baseUrl: row.baseUrl })),
    })
    return this.transaction(version, async tx => {
      if (input.apiKey?.trim()) {
        const sealed = this.deps.credentials.seal(
          this.scope(target.connectionId),
          apiKey,
        )
        await tx
          .update(modelConnections)
          .set({ encryptedApiKey: sealed, nonce: JSON.parse(sealed).nonce })
          .where(
            and(
              eq(modelConnections.id, target.connectionId),
              eq(modelConnections.userId, this.owner.userId),
            ),
          )
      }
      await tx
        .update(modelEntries)
        .set({
          displayName: input.displayName,
          contextWindow: input.contextWindow,
          status: 'connected',
          lastTestedAt: new Date(),
          lastError: null,
        })
        .where(
          and(
            eq(modelEntries.id, id),
            eq(modelEntries.userId, this.owner.userId),
          ),
        )
      await tx
        .update(modelEntries)
        .set({ status: 'connected', lastTestedAt: new Date() })
        .where(
          and(
            eq(modelEntries.connectionId, target.connectionId),
            eq(modelEntries.userId, this.owner.userId),
          ),
        )
    })
  }
  async deleteModel(version: number, id: string): Promise<View> {
    const current = await this.getSettings()
    if (!current.models.some(model => model.id === id))
      throw new SettingsError(404, 'Model not found')
    if (current.conversationDefaults.modelEntryId === id)
      throw new SettingsError(409, 'Cannot delete the default model')
    const workflow = current.workflowModels
    if (
      workflow.mode === 'custom' &&
      [workflow.outline, workflow.document].some(
        stage => stage.modelEntryId === id,
      )
    ) {
      throw new SettingsError(409, '请先在工作流设置中更换该模型')
    }
    const connectionId = current.models.find(
      model => model.id === id,
    )!.connectionId
    return this.transaction(version, async tx => {
      const left = await tx
        .select({ id: modelEntries.id })
        .from(modelEntries)
        .where(
          and(
            eq(modelEntries.connectionId, connectionId),
            eq(modelEntries.userId, this.owner.userId),
          ),
        )
      const remaining = left.filter(model => model.id !== id)
      const invalidRuns = remaining.length
        ? or(
            eq(knowledgeRuns.modelEntryId, id),
            eq(knowledgeRuns.documentModelEntryId, id),
          )
        : or(
            eq(knowledgeRuns.connectionId, connectionId),
            eq(knowledgeRuns.documentConnectionId, connectionId),
          )
      await tx
        .update(knowledgeRuns)
        .set({ status: 'failed', suspendedStep: null })
        .where(
          and(
            eq(knowledgeRuns.userId, this.owner.userId),
            invalidRuns,
            notInArray(knowledgeRuns.status, [
              'completed',
              'failed',
              'cancelling',
              'cancelled',
            ]),
          ),
        )
      await tx
        .update(knowledgeRuns)
        .set({
          modelEntryId: null,
          connectionId: null,
          documentModelEntryId: null,
          documentConnectionId: null,
        })
        .where(and(eq(knowledgeRuns.userId, this.owner.userId), invalidRuns))
      const deleted = await tx
        .delete(modelEntries)
        .where(
          and(
            eq(modelEntries.id, id),
            eq(modelEntries.userId, this.owner.userId),
          ),
        )
        .returning()
      if (!deleted.length) throw new SettingsError(404, 'Model not found')
      if (!remaining.length)
        await tx
          .delete(modelConnections)
          .where(
            and(
              eq(modelConnections.id, connectionId),
              eq(modelConnections.userId, this.owner.userId),
            ),
          )
    })
  }
  async saveWebSearch(version: number, apiKey: string): Promise<View> {
    const key = apiKey.trim() || (await this.webSearchApiKey())
    if (!key) throw new SettingsError(400, 'API key is required')
    try {
      await (this.deps.webSearchTester ?? testWebSearchConnection)(key)
    } catch (error) {
      throw new SettingsError(
        502,
        (error as Error).message.split(key).join('[redacted]'),
      )
    }
    const sealed = this.deps.credentials.seal(
      this.scope(this.owner.userId, 'search'),
      key,
    )
    return this.transaction(version, async tx => {
      await writeSearchSettings(
        tx,
        this.owner.userId,
        {
          provider: 'deepseek',
          encryptedApiKey: sealed,
          nonce: JSON.parse(sealed).nonce,
          status: 'connected',
          lastTestedAt: new Date(),
          lastError: null,
        },
        false,
      )
    })
  }
  async saveWorkflowModels(
    version: number,
    input: WorkflowModels,
  ): Promise<View> {
    return this.transaction(version, async tx => {
      if (input.mode === 'custom') {
        const { models } = await this.snapshot(tx)
        for (const stage of [input.outline, input.document]) {
          const entry = models.find(item => item.id === stage.modelEntryId)
          if (!entry) throw new SettingsError(404, '模型不存在，请重新选择')
          if (entry.status !== 'connected')
            throw new SettingsError(400, '请选择已连接的模型')
          const levels =
            entry.providerId === 'custom' ? [] : entry.reasoningLevels
          if (!supportsLevel(levels, stage.reasoningLevel)) {
            throw new SettingsError(400, '请检查所选模型支持的思考强度')
          }
        }
      }
      await tx
        .update(userSettings)
        .set({ workflowModels: input.mode === 'custom' ? input : null })
        .where(eq(userSettings.userId, this.owner.userId))
    })
  }
  async saveConversationDefaults(
    version: number,
    input: SaveConversationDefaultsInput,
  ): Promise<View> {
    const current = await this.getSettings()
    const selected = current.models.find(
      model => model.id === input.modelEntryId,
    )
    if (!selected) throw new SettingsError(404, 'Model not found')
    const level = input.reasoningLevel ?? selected.defaultReasoningLevel
    if (!supportsLevel(selected.reasoningLevels, level))
      throw new SettingsError(400, 'Invalid reasoning level')
    if (
      input.contextUsageLimit != null &&
      !getAvailableContextLimits(selected.contextWindow ?? null).includes(
        input.contextUsageLimit,
      )
    )
      throw new SettingsError(400, 'Unsupported context usage limit')
    return this.transaction(version, async tx => {
      await tx
        .update(userSettings)
        .set({
          defaultModelEntryId: input.modelEntryId,
          defaultReasoningLevel: level ?? null,
          contextUsageLimit: input.contextUsageLimit,
        })
        .where(eq(userSettings.userId, this.owner.userId))
    })
  }
}

export function settingsFor(owner: { userId: string }, deps: SettingsDeps) {
  return new SettingsStore(owner, deps)
}
