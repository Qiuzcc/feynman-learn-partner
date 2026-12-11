import {
  testModelConnections,
  testWebSearchConnection,
  type ModelTestInput,
  type ModelTestResult,
} from './model-connection-tester'
import { PROVIDER_PRESETS } from './provider-presets'
import {
  SettingsRepository,
  type ConversationDefaultsInput,
  type CreateModelsInput,
  type UpdateModelInput,
} from './settings-repository'
import {
  CONTEXT_LIMIT_TIERS,
  type ReasoningLevel,
  type SettingsResponse,
  type SettingsSnapshot,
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

  constructor(message: string) {
    super(message)
    this.name = 'SettingsConnectionError'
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

  private async testModels(
    apiKey: string,
    input: CreateModelsInput,
  ): Promise<void> {
    const results = await this.modelTester({
      apiKey,
      models: input.models.map(model => ({
        modelId: model.modelId,
        baseUrl: input.baseUrl,
      })),
    })
    const failure = results.find(result => !result.success)
    if (failure && !failure.success) {
      throw new SettingsConnectionError(failure.error)
    }
  }

  async createModels(input: CreateModelsInput): Promise<SettingsResponse> {
    if (!input.models.length) {
      throw new SettingsValidationError('At least one model is required')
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

    await this.testModels(apiKey, input)
    try {
      return this.toResponse(
        await this.repository.createModels({ ...input, apiKey }),
      )
    } catch (error) {
      throw this.repositoryError(error)
    }
  }

  async updateModel(
    id: string,
    input: UpdateModelInput,
  ): Promise<SettingsResponse> {
    const { model } = await this.requireModel(id)
    if (input.apiKey?.trim()) {
      await this.testModels(input.apiKey, {
        providerId: model.providerId,
        providerName: model.providerName,
        baseUrl: model.baseUrl,
        models: [{ modelId: model.modelId }],
      })
    }
    try {
      const update = { ...input }
      // A blank key means "keep the existing key", just like an omitted key.
      if (!update.apiKey?.trim()) delete update.apiKey
      return this.toResponse(await this.repository.updateModel(id, update))
    } catch (error) {
      throw this.repositoryError(error)
    }
  }

  async deleteModel(id: string): Promise<SettingsResponse> {
    const { snapshot } = await this.requireModel(id)
    if (snapshot.conversationDefaults.modelEntryId === id) {
      throw new SettingsConflictError('Cannot delete the default model')
    }
    try {
      return this.toResponse(await this.repository.deleteModel(id))
    } catch (error) {
      throw this.repositoryError(error)
    }
  }

  async saveWebSearch(apiKey: string): Promise<SettingsResponse> {
    if (!apiKey.trim()) {
      throw new SettingsValidationError('Web search API key is required')
    }
    try {
      await this.webSearchTester(apiKey)
    } catch (error) {
      throw new SettingsConnectionError(
        error instanceof Error
          ? error.message
          : 'Web search connection test failed',
      )
    }
    try {
      return this.toResponse(await this.repository.saveWebSearchKey(apiKey))
    } catch (error) {
      throw this.repositoryError(error)
    }
  }

  async saveConversationDefaults(
    input: ConversationDefaultsInput,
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
    try {
      return this.toResponse(
        await this.repository.saveConversationDefaults(input),
      )
    } catch (error) {
      throw this.repositoryError(error)
    }
  }

  getConnectionApiKey(connectionId: string): Promise<string | null> {
    return this.repository.getConnectionApiKey(connectionId)
  }

  private repositoryError(error: unknown): Error {
    if (error instanceof Error) {
      return new SettingsValidationError(error.message)
    }
    return new SettingsValidationError('Invalid settings input')
  }
}
