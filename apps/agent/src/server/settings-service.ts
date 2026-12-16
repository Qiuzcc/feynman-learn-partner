import type {
  ConversationModelConfigInput,
  CreateModelsInput,
  ModelTestResult,
  ReasoningLevel,
  SaveConversationDefaultsInput,
  SettingsResponse,
  SettingsSnapshot,
  UpdateModelInput,
} from '@feynman-learn-partner/contracts'
import {
  testModelConnections,
  testWebSearchConnection,
  type ModelTestInput,
} from './model-connection-tester'
import { PROVIDER_PRESETS } from './provider-presets'
import { SettingsRepository } from './settings-repository'
import { ConversationConfigurationError } from './conversation-service'
import {
  CONTEXT_LIMIT_TIERS,
  type ConversationRuntimeConfig,
} from './settings-types'

export class SettingsValidationError extends Error {
  readonly status = 400

  constructor(message: string) {
    super(message)
    this.name = 'SettingsValidationError'
  }
}

export class SettingsConnectionError extends Error {
  readonly status = 502
  readonly results?: ModelTestResult[]

  constructor(message: string, results?: ModelTestResult[]) {
    super(message)
    this.name = 'SettingsConnectionError'
    if (results) this.results = results
  }
}

export class SettingsConflictError extends Error {
  readonly status = 409

  constructor(message: string) {
    super(message)
    this.name = 'SettingsConflictError'
  }
}

export type SettingsServiceOptions = {
  modelTester?: (input: ModelTestInput) => Promise<ModelTestResult[]>
  webSearchTester?: (apiKey: string) => Promise<void>
}

export class SettingsService {
  private readonly modelTester: (
    input: ModelTestInput,
  ) => Promise<ModelTestResult[]>
  private readonly webSearchTester: (apiKey: string) => Promise<void>

  constructor(
    private readonly repository: SettingsRepository,
    options: SettingsServiceOptions = {},
  ) {
    this.modelTester = options.modelTester ?? testModelConnections
    this.webSearchTester = options.webSearchTester ?? testWebSearchConnection
  }

  async getSettings(): Promise<SettingsResponse> {
    return {
      ...(await this.repository.getSnapshot()),
      providerPresets: PROVIDER_PRESETS,
    }
  }

  private toResponse(snapshot: SettingsSnapshot): SettingsResponse {
    return { ...snapshot, providerPresets: PROVIDER_PRESETS }
  }

  private async requireModel(modelId: string) {
    const snapshot = await this.repository.getSnapshot()
    const model = snapshot.models.find(model => model.id === modelId)
    if (!model) throw new SettingsValidationError('Model not found')
    return { snapshot, model }
  }

  private sanitizeResults(
    results: ModelTestResult[],
    apiKey: string,
  ): ModelTestResult[] {
    return results.map(result =>
      result.success
        ? { modelId: result.modelId, success: true }
        : {
            modelId: result.modelId,
            success: false,
            error: result.error.split(apiKey).join('[redacted]').slice(0, 500),
          },
    )
  }

  private async testModels(
    apiKey: string,
    input: CreateModelsInput,
  ): Promise<ModelTestResult[]> {
    return this.sanitizeResults(
      await this.modelTester({
        apiKey,
        models: input.models.map(model => ({
          modelId: model.modelId,
          baseUrl: input.baseUrl,
        })),
      }),
      apiKey,
    )
  }

  private validateCustomReasoning(input: {
    reasoningLevels?: ReasoningLevel[]
  }): void {
    if (input.reasoningLevels?.length) {
      throw new SettingsValidationError(
        'Custom models do not support reasoning levels',
      )
    }
  }

  async createModels(input: CreateModelsInput): Promise<SettingsResponse> {
    if (!input.models.length) {
      throw new SettingsValidationError('At least one model is required')
    }
    if (input.providerId === 'custom') {
      for (const model of input.models) this.validateCustomReasoning(model)
    }
    const snapshot = await this.repository.getSnapshot()
    const connection = snapshot.connections.find(
      connection =>
        connection.providerId === input.providerId &&
        connection.baseUrl === input.baseUrl,
    )
    const apiKey = input.apiKey?.trim()
      ? input.apiKey
      : connection
        ? ((await this.repository.getConnectionApiKey(connection.id)) ?? '')
        : ''
    if (!apiKey) {
      throw new SettingsValidationError('API key is required')
    }

    // A supplied key replaces the shared connection key, so every model that
    // will use it must pass before the repository writes anything.
    const modelsToTest =
      connection && input.apiKey?.trim()
        ? [
            ...snapshot.models
              .filter(model => model.connectionId === connection.id)
              .map(model => ({ modelId: model.modelId })),
            ...input.models,
          ]
        : input.models
    const uniqueModels = [
      ...new Map(modelsToTest.map(model => [model.modelId, model])).values(),
    ]
    const results = await this.testModels(apiKey, {
      ...input,
      models: uniqueModels,
    })
    const failure = results.find(result => !result.success)
    if (failure && !failure.success) {
      throw new SettingsConnectionError(failure.error, results)
    }
    const successfulModelIds = results
      .filter(result => result.success)
      .map(result => result.modelId)
    return this.toResponse(
      await this.repository.createModels(
        { ...input, apiKey },
        successfulModelIds,
      ),
    )
  }

  async updateModel(
    id: string,
    input: UpdateModelInput,
  ): Promise<SettingsResponse> {
    const { snapshot, model } = await this.requireModel(id)
    if (model.providerId === 'custom') this.validateCustomReasoning(input)
    const apiKey = input.apiKey?.trim()
      ? input.apiKey
      : ((await this.repository.getConnectionApiKey(model.connectionId)) ?? '')
    if (!apiKey) {
      throw new SettingsValidationError('API key is required')
    }
    // Every update acts as a connection re-test. A supplied key will replace
    // the shared key, so all siblings must pass before the repository writes.
    const results = await this.testModels(apiKey, {
      providerId: model.providerId,
      providerName: model.providerName,
      baseUrl: model.baseUrl,
      models: snapshot.models
        .filter(sibling => sibling.connectionId === model.connectionId)
        .map(sibling => ({ modelId: sibling.modelId })),
    })
    const failure = results.find(result => !result.success)
    if (failure && !failure.success) {
      // Persist only test status for the models actually tested. Metadata and
      // key rotation must not be applied after a failed re-test.
      await this.repository.recordModelTestResults(model.connectionId, results)
      throw new SettingsConnectionError(failure.error, results)
    }
    const update = { ...input }
    // A blank key means "keep the existing key", just like an omitted key.
    if (!update.apiKey?.trim()) delete update.apiKey
    return this.toResponse(
      await this.repository.updateModel(
        id,
        update,
        results.filter(result => result.success).map(result => result.modelId),
      ),
    )
  }

  async deleteModel(id: string): Promise<SettingsResponse> {
    const { snapshot } = await this.requireModel(id)
    if (snapshot.conversationDefaults.modelEntryId === id) {
      throw new SettingsConflictError('Cannot delete the default model')
    }
    return this.toResponse(await this.repository.deleteModel(id))
  }

  async saveWebSearch(apiKey: string): Promise<SettingsResponse> {
    // A blank key retests and preserves the configured secret, matching model
    // connection updates. An unconfigured search still requires a new key.
    const key = apiKey.trim()
      ? apiKey
      : ((await this.repository.getWebSearchApiKey()) ?? '')
    if (!key) {
      throw new SettingsValidationError('Web search API key is required')
    }
    try {
      await this.webSearchTester(key)
    } catch (error) {
      throw new SettingsConnectionError(
        error instanceof Error
          ? error.message
          : 'Web search connection test failed',
      )
    }
    return this.toResponse(await this.repository.saveWebSearchKey(key))
  }

  async saveConversationDefaults(
    input: SaveConversationDefaultsInput,
  ): Promise<SettingsResponse> {
    if (!input.modelEntryId) {
      throw new SettingsValidationError('Default model is required')
    }
    if (
      input.contextUsageLimit !== undefined &&
      input.contextUsageLimit !== null &&
      !CONTEXT_LIMIT_TIERS.some(tier => tier === input.contextUsageLimit)
    ) {
      throw new SettingsValidationError('Unsupported context usage limit')
    }
    if (
      input.reasoningLevel !== undefined &&
      !['off', 'standard', 'deep'].includes(
        input.reasoningLevel as ReasoningLevel,
      )
    ) {
      throw new SettingsValidationError('Invalid reasoning level')
    }
    await this.requireModel(input.modelEntryId)
    return this.toResponse(
      await this.repository.saveConversationDefaults(input),
    )
  }

  buildRuntimeConfig(
    input: ConversationModelConfigInput,
  ): Promise<ConversationRuntimeConfig> {
    return this.repository.buildRuntimeConfig(input)
  }

  async getConversationRuntimeConfig(): Promise<ConversationRuntimeConfig> {
    const snapshot = await this.repository.getSnapshot()
    if (!snapshot.conversationDefaults.modelEntryId) {
      throw new ConversationConfigurationError()
    }
    return this.repository.getConversationRuntimeConfig()
  }

  getWebSearchApiKey(): Promise<string | null> {
    return this.repository.getWebSearchApiKey()
  }

  getConnectionApiKey(connectionId: string): Promise<string | null> {
    return this.repository.getConnectionApiKey(connectionId)
  }
}
