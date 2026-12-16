import { request } from '@/lib/request'
import type {
  CreateModelsInput,
  SaveConversationDefaultsInput,
  SaveWebSearchInput,
  SettingsResponse,
  UpdateModelInput,
} from '@feynman-learn-partner/contracts'

export function getSettings(
  fetchImpl?: typeof fetch,
): Promise<SettingsResponse> {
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
