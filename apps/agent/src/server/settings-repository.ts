import { randomUUID } from 'node:crypto'

import {
  createClient,
  type Client,
  type Row,
  type Transaction,
} from '@libsql/client'

import type {
  CreateModelsInput,
  ConversationModelConfigInput,
  ModelEntry,
  ReasoningLevel,
  SaveConversationDefaultsInput,
  SettingsSnapshot,
  UpdateModelInput,
} from '@feynman-learn-partner/contracts'
import {
  CONTEXT_LIMIT_TIERS,
  DEFAULT_CONTEXT_LIMIT,
  getAvailableContextLimits,
  type ConversationRuntimeConfig,
} from './settings-types'

export type InitialSettingsImportInput = {
  connectionId: string
  modelEntryId: string
  providerId: string
  providerName: string
  baseUrl: string
  apiKey: string
  modelId: string
  conversationDefaults: {
    reasoningLevel?: ReasoningLevel
    contextUsageLimit?: number | null
  }
  webSearchApiKey?: string
}

type AppSettingsRow = Row & {
  default_model_id: string | null
  default_reasoning_level: ReasoningLevel
  context_usage_limit: number | null
  web_search_api_key: string | null
  web_search_status: ModelEntry['status']
  web_search_last_tested_at: string | null
  web_search_last_error: string | null
}

type ConnectionRow = Row & {
  id: string
  provider_id: string
  provider_name: string
  base_url: string
  api_key: string
}

type ModelRow = Row & {
  id: string
  connection_id: string
  provider_id: string
  provider_name: string
  base_url: string
  model_id: string
  display_name: string | null
  context_window: number | null
  reasoning_levels: string
  status: ModelEntry['status']
  last_tested_at: string | null
  last_error: string | null
}

const REASONING_LEVELS = new Set<ReasoningLevel>(['off', 'standard', 'deep'])

function validateReasoningLevels(levels: ReasoningLevel[]): void {
  if (levels.some(level => !REASONING_LEVELS.has(level))) {
    throw new Error('Invalid reasoning level')
  }
}

function validateContextWindow(contextWindow: number | null | undefined): void {
  if (
    contextWindow !== null &&
    contextWindow !== undefined &&
    (!Number.isInteger(contextWindow) || contextWindow <= 0)
  ) {
    throw new Error('Context window must be a positive integer')
  }
}

function parseReasoningLevels(value: string): ReasoningLevel[] {
  try {
    const levels: unknown = JSON.parse(value)
    if (
      !Array.isArray(levels) ||
      levels.some(level => typeof level !== 'string')
    ) {
      throw new Error('Invalid stored reasoning levels')
    }
    return levels as ReasoningLevel[]
  } catch {
    throw new Error('Invalid stored reasoning levels')
  }
}

function toModelEntry(row: ModelRow): ModelEntry {
  return {
    id: row.id,
    connectionId: row.connection_id,
    providerId: row.provider_id,
    providerName: row.provider_name,
    baseUrl: row.base_url,
    modelId: row.model_id,
    ...(row.display_name === null ? {} : { displayName: row.display_name }),
    ...(row.context_window === null
      ? {}
      : { contextWindow: row.context_window }),
    reasoningLevels: parseReasoningLevels(row.reasoning_levels),
    status: row.status,
    ...(row.last_tested_at === null
      ? {}
      : { lastTestedAt: row.last_tested_at }),
    ...(row.last_error === null ? {} : { lastError: row.last_error }),
  }
}

export class SettingsRepository {
  private readonly client: Client
  private initPromise: Promise<void> | undefined

  constructor(options: { url: string }) {
    this.client = createClient({ url: options.url })
  }

  private init(): Promise<void> {
    this.initPromise ??= this.initialize().catch(error => {
      this.initPromise = undefined
      throw error
    })
    return this.initPromise
  }

  private async initialize(): Promise<void> {
    await this.client.execute('PRAGMA foreign_keys = ON')
    await this.client.executeMultiple(`
      CREATE TABLE IF NOT EXISTS app_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        default_model_id TEXT REFERENCES model_entries(id) ON DELETE RESTRICT,
        default_reasoning_level TEXT NOT NULL DEFAULT 'standard'
          CHECK (default_reasoning_level IN ('off', 'standard', 'deep')),
        context_usage_limit INTEGER DEFAULT 200000
          CHECK (context_usage_limit IN (200000, 400000, 1024000)),
        web_search_api_key TEXT,
        web_search_status TEXT NOT NULL DEFAULT 'untested'
          CHECK (web_search_status IN ('connected', 'untested', 'error')),
        web_search_last_tested_at TEXT,
        web_search_last_error TEXT
      );
      CREATE TABLE IF NOT EXISTS model_connections (
        id TEXT PRIMARY KEY,
        provider_id TEXT NOT NULL,
        provider_name TEXT NOT NULL,
        base_url TEXT NOT NULL,
        api_key TEXT NOT NULL,
        UNIQUE (provider_id, base_url)
      );
      CREATE TABLE IF NOT EXISTS model_entries (
        id TEXT PRIMARY KEY,
        connection_id TEXT NOT NULL REFERENCES model_connections(id) ON DELETE RESTRICT,
        provider_id TEXT NOT NULL,
        provider_name TEXT NOT NULL,
        base_url TEXT NOT NULL,
        model_id TEXT NOT NULL,
        display_name TEXT,
        context_window INTEGER,
        reasoning_levels TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'untested'
          CHECK (status IN ('connected', 'untested', 'error')),
        last_tested_at TEXT,
        last_error TEXT,
        UNIQUE (connection_id, model_id)
      );
      CREATE INDEX IF NOT EXISTS idx_model_entries_connection
        ON model_entries (connection_id);
      INSERT OR IGNORE INTO app_settings (id, context_usage_limit) VALUES (1, 200000);
    `)
  }

  private async beginTransaction(): Promise<Transaction> {
    await this.init()
    const transaction = await this.client.transaction('write')
    // Foreign key enforcement is per-connection, including pooled transactions.
    await transaction.execute('PRAGMA foreign_keys = ON')
    return transaction
  }

  async getSnapshot(): Promise<SettingsSnapshot> {
    await this.init()
    const settingsResult = await this.client.execute(
      'SELECT * FROM app_settings WHERE id = 1',
    )
    const settings = settingsResult.rows[0] as AppSettingsRow | undefined
    const [connections, models] = await Promise.all([
      this.client.execute(
        'SELECT id, provider_id, provider_name, base_url, api_key FROM model_connections ORDER BY rowid',
      ),
      this.client.execute('SELECT * FROM model_entries ORDER BY rowid'),
    ])

    return {
      models: models.rows.map(row => toModelEntry(row as ModelRow)),
      connections: connections.rows.map(row => {
        const connection = row as ConnectionRow
        return {
          id: connection.id,
          providerId: connection.provider_id,
          providerName: connection.provider_name,
          baseUrl: connection.base_url,
          apiKeyConfigured: connection.api_key.length > 0,
        }
      }),
      webSearch: {
        provider: 'deepseek',
        apiKeyConfigured: Boolean(settings?.web_search_api_key),
        status: settings?.web_search_status ?? 'untested',
        ...(settings?.web_search_last_tested_at
          ? { lastTestedAt: settings.web_search_last_tested_at }
          : {}),
        ...(settings?.web_search_last_error
          ? { lastError: settings.web_search_last_error }
          : {}),
      },
      conversationDefaults: {
        modelEntryId: settings?.default_model_id ?? null,
        reasoningLevel: settings?.default_reasoning_level ?? 'standard',
        contextUsageLimit: settings
          ? settings.context_usage_limit
          : DEFAULT_CONTEXT_LIMIT,
      },
    }
  }

  /**
   * Server-only secret accessor for outbound provider requests.
   * Never include the returned key in snapshots or other client-facing DTOs.
   */
  async getConnectionApiKey(connectionId: string): Promise<string | null> {
    await this.init()
    const result = await this.client.execute({
      sql: 'SELECT api_key FROM model_connections WHERE id = ?',
      args: [connectionId],
    })
    const row = result.rows[0] as Pick<ConnectionRow, 'api_key'> | undefined
    return row ? String(row.api_key) : null
  }

  /**
   * Server-only secret accessor for outbound web search requests.
   * Never include the returned key in snapshots or other client-facing DTOs.
   */
  async getWebSearchApiKey(): Promise<string | null> {
    await this.init()
    const result = await this.client.execute({
      sql: 'SELECT web_search_api_key FROM app_settings WHERE id = 1',
    })
    const row = result.rows[0] as
      Pick<AppSettingsRow, 'web_search_api_key'> | undefined
    return row?.web_search_api_key ? String(row.web_search_api_key) : null
  }

  async isEmpty(): Promise<boolean> {
    await this.init()
    const result = await this.client.execute(`
      SELECT
        EXISTS (SELECT 1 FROM model_connections) AS has_connections,
        EXISTS (SELECT 1 FROM model_entries) AS has_models,
        EXISTS (SELECT 1 FROM app_settings WHERE id = 1 AND web_search_api_key IS NOT NULL) AS has_web_search
    `)
    const row = result.rows[0]
    return !row?.has_connections && !row?.has_models && !row?.has_web_search
  }

  async importInitialSettings(
    input: InitialSettingsImportInput,
  ): Promise<SettingsSnapshot> {
    const contextUsageLimit =
      input.conversationDefaults.contextUsageLimit === undefined
        ? DEFAULT_CONTEXT_LIMIT
        : input.conversationDefaults.contextUsageLimit
    if (
      contextUsageLimit !== null &&
      !CONTEXT_LIMIT_TIERS.some(tier => tier === contextUsageLimit)
    ) {
      throw new Error('Unsupported context usage limit')
    }
    const reasoningLevel =
      input.conversationDefaults.reasoningLevel ?? 'standard'
    if (!REASONING_LEVELS.has(reasoningLevel)) {
      throw new Error('Invalid reasoning level')
    }
    if (input.webSearchApiKey !== undefined && !input.webSearchApiKey.trim()) {
      throw new Error('Web search API key is required')
    }

    const transaction = await this.beginTransaction()
    try {
      const existing = await transaction.execute(`
        SELECT
          EXISTS (SELECT 1 FROM model_connections) AS has_connections,
          EXISTS (SELECT 1 FROM model_entries) AS has_models,
          EXISTS (SELECT 1 FROM app_settings WHERE id = 1 AND web_search_api_key IS NOT NULL) AS has_web_search
      `)
      const row = existing.rows[0]
      if (row?.has_connections || row?.has_models || row?.has_web_search) {
        throw new Error('Settings are already configured')
      }

      await transaction.execute({
        sql: `INSERT INTO model_connections
          (id, provider_id, provider_name, base_url, api_key) VALUES (?, ?, ?, ?, ?)`,
        args: [
          input.connectionId,
          input.providerId,
          input.providerName,
          input.baseUrl,
          input.apiKey,
        ],
      })
      await transaction.execute({
        sql: `INSERT INTO model_entries
          (id, connection_id, provider_id, provider_name, base_url, model_id,
           display_name, context_window, reasoning_levels)
          VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, '[]')`,
        args: [
          input.modelEntryId,
          input.connectionId,
          input.providerId,
          input.providerName,
          input.baseUrl,
          input.modelId,
        ],
      })
      await transaction.execute({
        sql: `UPDATE app_settings SET default_model_id = ?, default_reasoning_level = ?,
          context_usage_limit = ? WHERE id = 1`,
        args: [input.modelEntryId, reasoningLevel, contextUsageLimit],
      })
      if (input.webSearchApiKey !== undefined) {
        await transaction.execute({
          sql: `UPDATE app_settings SET web_search_api_key = ?, web_search_status = 'untested',
            web_search_last_tested_at = NULL, web_search_last_error = NULL WHERE id = 1`,
          args: [input.webSearchApiKey],
        })
      }
      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      throw error
    }
    return this.getSnapshot()
  }

  async getConversationRuntimeConfig(): Promise<ConversationRuntimeConfig> {
    await this.init()
    const result = await this.client.execute(`
      SELECT m.*, s.default_reasoning_level, s.context_usage_limit
      FROM app_settings s
      JOIN model_entries m ON m.id = s.default_model_id
      WHERE s.id = 1
    `)
    const row = result.rows[0] as
      | (ModelRow & {
          default_reasoning_level: ReasoningLevel
          context_usage_limit: number | null
        })
      | undefined
    if (!row) throw new Error('No default model configured')

    return {
      modelEntryId: row.id,
      connectionId: row.connection_id,
      providerId: row.provider_id,
      providerName: row.provider_name,
      baseUrl: row.base_url,
      modelId: row.model_id,
      // Custom models have no reasoning options; omit the field entirely.
      ...(parseReasoningLevels(row.reasoning_levels).length > 0
        ? { reasoningLevel: row.default_reasoning_level }
        : {}),
      contextUsageLimit: row.context_usage_limit,
    }
  }

  async buildRuntimeConfig(
    input: ConversationModelConfigInput,
  ): Promise<ConversationRuntimeConfig> {
    await this.init()
    const result = await this.client.execute({
      sql: 'SELECT * FROM model_entries WHERE id = ?',
      args: [input.modelEntryId],
    })
    const row = result.rows[0] as ModelRow | undefined
    if (!row) throw new Error('Model not found')
    const levels = parseReasoningLevels(row.reasoning_levels)
    if (
      input.reasoningLevel !== undefined &&
      !levels.includes(input.reasoningLevel)
    ) {
      throw new Error('Invalid reasoning level')
    }
    if (
      input.contextUsageLimit !== null &&
      !getAvailableContextLimits(row.context_window).includes(
        input.contextUsageLimit,
      )
    ) {
      throw new Error('Unsupported context usage limit')
    }
    return {
      modelEntryId: row.id,
      connectionId: row.connection_id,
      providerId: row.provider_id,
      providerName: row.provider_name,
      baseUrl: row.base_url,
      modelId: row.model_id,
      ...(input.reasoningLevel !== undefined
        ? { reasoningLevel: input.reasoningLevel }
        : {}),
      contextUsageLimit: input.contextUsageLimit,
    }
  }

  async createModels(
    input: CreateModelsInput,
    successfulModelIds: string[] = [],
  ): Promise<SettingsSnapshot> {
    if (!input.models.length) throw new Error('At least one model is required')
    for (const model of input.models) {
      validateContextWindow(model.contextWindow)
      validateReasoningLevels(model.reasoningLevels ?? [])
    }

    const transaction = await this.beginTransaction()
    const testedAt = new Date().toISOString()
    const successful = new Set(successfulModelIds)
    try {
      const existing = await transaction.execute({
        sql: 'SELECT id, api_key FROM model_connections WHERE provider_id = ? AND base_url = ?',
        args: [input.providerId, input.baseUrl],
      })
      let connectionId = existing.rows[0]?.id
      if (connectionId) {
        if (input.apiKey) {
          await transaction.execute({
            sql: 'UPDATE model_connections SET api_key = ? WHERE id = ?',
            args: [input.apiKey, String(connectionId)],
          })
        }
      } else {
        connectionId = randomUUID()
        await transaction.execute({
          sql: `INSERT INTO model_connections
            (id, provider_id, provider_name, base_url, api_key) VALUES (?, ?, ?, ?, ?)`,
          args: [
            connectionId,
            input.providerId,
            input.providerName,
            input.baseUrl,
            input.apiKey ?? '',
          ],
        })
      }

      for (const model of input.models) {
        const tested = successful.has(model.modelId)
        await transaction.execute({
          sql: `INSERT INTO model_entries
            (id, connection_id, provider_id, provider_name, base_url, model_id,
             display_name, context_window, reasoning_levels, status, last_tested_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            randomUUID(),
            String(connectionId),
            input.providerId,
            input.providerName,
            input.baseUrl,
            model.modelId,
            model.displayName ?? null,
            model.contextWindow ?? null,
            JSON.stringify(model.reasoningLevels ?? []),
            tested ? 'connected' : 'untested',
            tested ? testedAt : null,
          ],
        })
      }
      if (successfulModelIds.length) {
        const placeholders = successfulModelIds.map(() => '?').join(', ')
        await transaction.execute({
          sql: `UPDATE model_entries SET status = 'connected', last_tested_at = ?,
                last_error = NULL WHERE connection_id = ? AND model_id IN (${placeholders})`,
          args: [testedAt, String(connectionId), ...successfulModelIds],
        })
      }
      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      throw error
    }
    return this.getSnapshot()
  }

  async updateModel(
    id: string,
    input: UpdateModelInput,
    successfulModelIds: string[] = [],
  ): Promise<SettingsSnapshot> {
    validateContextWindow(input.contextWindow)
    validateReasoningLevels(input.reasoningLevels ?? [])
    const transaction = await this.beginTransaction()
    const testedAt = new Date().toISOString()
    try {
      const existing = await transaction.execute({
        sql: 'SELECT connection_id FROM model_entries WHERE id = ?',
        args: [id],
      })
      const connectionId = existing.rows[0]?.connection_id
      if (!connectionId) throw new Error(`Model not found: ${id}`)

      await transaction.execute({
        sql: `UPDATE model_entries
          SET display_name = COALESCE(?, display_name),
              context_window = CASE WHEN ? THEN ? ELSE context_window END,
              reasoning_levels = COALESCE(?, reasoning_levels)
          WHERE id = ?`,
        args: [
          input.displayName ?? null,
          input.contextWindow === undefined ? 0 : 1,
          input.contextWindow ?? null,
          input.reasoningLevels ? JSON.stringify(input.reasoningLevels) : null,
          id,
        ],
      })
      if (input.apiKey) {
        await transaction.execute({
          sql: 'UPDATE model_connections SET api_key = ? WHERE id = ?',
          args: [input.apiKey, String(connectionId)],
        })
      }
      if (successfulModelIds.length) {
        const placeholders = successfulModelIds.map(() => '?').join(', ')
        await transaction.execute({
          sql: `UPDATE model_entries SET status = 'connected', last_tested_at = ?,
                last_error = NULL WHERE connection_id = ? AND model_id IN (${placeholders})`,
          args: [testedAt, String(connectionId), ...successfulModelIds],
        })
      }
      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      throw error
    }
    return this.getSnapshot()
  }

  /** Persist test outcomes only, leaving metadata and secrets untouched. */
  async recordModelTestResults(
    connectionId: string,
    results: Array<
      | { modelId: string; success: true }
      | { modelId: string; success: false; error: string }
    >,
  ): Promise<void> {
    if (!results.length) return
    await this.init()
    const testedAt = new Date().toISOString()
    const transaction = await this.beginTransaction()
    try {
      for (const result of results) {
        await transaction.execute({
          sql: `UPDATE model_entries SET status = ?, last_tested_at = ?, last_error = ?
            WHERE connection_id = ? AND model_id = ?`,
          args: [
            result.success ? 'connected' : 'error',
            testedAt,
            result.success ? null : result.error,
            connectionId,
            result.modelId,
          ],
        })
      }
      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      throw error
    }
  }

  async deleteModel(id: string): Promise<SettingsSnapshot> {
    const transaction = await this.beginTransaction()
    try {
      const existing = await transaction.execute({
        sql: 'SELECT id FROM model_entries WHERE id = ?',
        args: [id],
      })
      if (!existing.rows[0]) throw new Error(`Model not found: ${id}`)
      const defaultModel = await transaction.execute({
        sql: 'SELECT default_model_id FROM app_settings WHERE id = 1',
      })
      if (defaultModel.rows[0]?.default_model_id === id) {
        throw new Error('Cannot delete the default model')
      }
      await transaction.execute({
        sql: 'DELETE FROM model_entries WHERE id = ?',
        args: [id],
      })
      await transaction.commit()
    } catch (error) {
      await transaction.rollback()
      throw error
    }
    return this.getSnapshot()
  }

  async saveWebSearchKey(apiKey: string): Promise<SettingsSnapshot> {
    if (!apiKey.trim()) throw new Error('Web search API key is required')
    await this.init()
    await this.client.execute({
      sql: `UPDATE app_settings SET web_search_api_key = ?, web_search_status = 'connected',
        web_search_last_tested_at = ?, web_search_last_error = NULL WHERE id = 1`,
      args: [apiKey, new Date().toISOString()],
    })
    return this.getSnapshot()
  }

  async saveConversationDefaults(
    input: SaveConversationDefaultsInput,
  ): Promise<SettingsSnapshot> {
    const contextUsageLimit =
      input.contextUsageLimit === undefined
        ? DEFAULT_CONTEXT_LIMIT
        : input.contextUsageLimit
    if (
      contextUsageLimit !== null &&
      !CONTEXT_LIMIT_TIERS.some(tier => tier === contextUsageLimit)
    ) {
      throw new Error('Unsupported context usage limit')
    }
    const reasoningLevel = input.reasoningLevel ?? 'standard'
    if (!REASONING_LEVELS.has(reasoningLevel)) {
      throw new Error('Invalid reasoning level')
    }

    await this.init()
    const model = await this.client.execute({
      sql: 'SELECT id FROM model_entries WHERE id = ?',
      args: [input.modelEntryId],
    })
    if (!model.rows[0])
      throw new Error(`Model not found: ${input.modelEntryId}`)
    await this.client.execute({
      sql: `UPDATE app_settings SET default_model_id = ?, default_reasoning_level = ?,
        context_usage_limit = ? WHERE id = 1`,
      args: [input.modelEntryId, reasoningLevel, contextUsageLimit],
    })
    return this.getSnapshot()
  }

  close(): void {
    this.client.close()
  }
}
