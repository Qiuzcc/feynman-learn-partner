import { request } from '@/lib/http/request'
import type { Scope } from '@/lib/workspace'
import { workspaceFetch } from '@/lib/http/workspace-fetch'
import type {
  CreateModelsInput,
  SaveConversationDefaultsInput,
  SaveWebSearchInput,
  SettingsResponse,
  UpdateModelInput,
  WorkflowModels,
} from '@feynman-learn-partner/contracts'

export type SettingsView = SettingsResponse & { version: number }

export function settingsApi(scope: Scope) {
  const transport = workspaceFetch(scope)
  async function send(
    path: string,
    method: string,
    version?: number,
    input?: unknown,
  ) {
    const view = await request<SettingsView>(
      `/settings${path}`,
      {
        method,
        headers: version === undefined ? {} : { 'If-Match': `"${version}"` },
        body: JSON.stringify(input),
      },
      transport,
      scope.origin,
    )
    scope.signal.throwIfAborted()
    return view
  }

  return {
    getSettings: () => send('', 'GET'),
    createModels: (version: number, input: CreateModelsInput) =>
      send('/models', 'POST', version, input),
    updateModel: (version: number, id: string, input: UpdateModelInput) =>
      send(`/models/${encodeURIComponent(id)}`, 'PUT', version, input),
    deleteModel: (version: number, id: string) =>
      send(`/models/${encodeURIComponent(id)}`, 'DELETE', version),
    saveWebSearch: (version: number, input: SaveWebSearchInput) =>
      send('/web-search', 'PUT', version, input),
    saveWorkflowModels: (version: number, input: WorkflowModels) =>
      send('/workflow-models', 'PUT', version, input),
    saveConversationDefaults: (
      version: number,
      input: SaveConversationDefaultsInput,
    ) => send('/conversation-defaults', 'PUT', version, input),
  }
}
