import { request } from '@/lib/request'
import type {
  ReasoningLevel,
  SettingsResponse,
} from './types'

export type CreateModelsInput = {
  providerId: string
  providerName: string
  baseUrl: string
  apiKey?: string
  models: Array<{
    modelId: string
    displayName?: string
    contextWindow?: number
    reasoningLevels?: ReasoningLevel[]
  }>
}

export type UpdateModelInput = {
  displayName?: string
  contextWindow?: number | null
  reasoningLevels?: ReasoningLevel[]
  apiKey?: string
}

export type SaveWebSearchInput = {
  apiKey: string
}

export type SaveConversationDefaultsInput = {
  modelEntryId: string
  reasoningLevel?: ReasoningLevel
  contextUsageLimit?: number | null
}

export function getSettings(fetchImpl?: typeof fetch): Promise<SettingsResponse> {
  return request<SettingsResponse>('/settings', { method: 'GET' }, fetchImpl)
}

export function createModels(
  input: CreateModelsInput,
  fetchImpl?: typeof fetch,
): Promise<SettingsResponse> {
  return request<SettingsResponse>(
    '/settings/models',
    { method: 'POST', body: JSON.stringify(input) },
    fetchImpl,
  )
}

export function updateModel(
  id: string,
  input: UpdateModelInput,
  fetchImpl?: typeof fetch,
): Promise<SettingsResponse> {
  return request<SettingsResponse>(
    `/settings/models/${encodeURIComponent(id)}`,
    { method: 'PUT', body: JSON.stringify(input) },
    fetchImpl,
  )
}

export function deleteModel(
  id: string,
  fetchImpl?: typeof fetch,
): Promise<SettingsResponse> {
  return request<SettingsResponse>(
    `/settings/models/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    fetchImpl,
  )
}

export function saveWebSearch(
  input: SaveWebSearchInput,
  fetchImpl?: typeof fetch,
): Promise<SettingsResponse> {
  return request<SettingsResponse>(
    '/settings/web-search',
    { method: 'PUT', body: JSON.stringify(input) },
    fetchImpl,
  )
}

export function saveConversationDefaults(
  input: SaveConversationDefaultsInput,
  fetchImpl?: typeof fetch,
): Promise<SettingsResponse> {
  return request<SettingsResponse>(
    '/settings/conversation-defaults',
    { method: 'PUT', body: JSON.stringify(input) },
    fetchImpl,
  )
}
