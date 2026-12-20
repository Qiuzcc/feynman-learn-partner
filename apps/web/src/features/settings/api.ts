import type { Scope } from '@/lib/workspace'
import { workspaceClient, readJson } from '@/lib/http/rpc'
import type {
  CreateModelsInput,
  SaveConversationDefaultsInput,
  SaveSpeechInput,
  SaveWebSearchInput,
  SettingsResponse,
  UpdateModelInput,
  WorkflowModels,
} from '@/lib/http/rpc-types'

export type SettingsView = SettingsResponse
export function settingsApi(scope: Scope) {
  const api = workspaceClient(scope).settings
  const header = (version: number) => ({ 'If-Match': `"${version}"` })
  return {
    getSettings: async () => readJson(await api.$get(), scope.signal),
    getSpeech: async () => readJson(await api.speech.$get(), scope.signal),
    saveSpeech: async (version: number, json: SaveSpeechInput) =>
      readJson(
        await api.speech.$put({ json }, { headers: header(version) }),
        scope.signal,
      ),
    createModels: async (version: number, json: CreateModelsInput) =>
      readJson(
        await api.models.$post({ json }, { headers: header(version) }),
        scope.signal,
      ),
    updateModel: async (version: number, id: string, json: UpdateModelInput) =>
      readJson(
        await api.models[':id'].$put(
          { param: { id: encodeURIComponent(id) }, json },
          { headers: header(version) },
        ),
        scope.signal,
      ),
    deleteModel: async (version: number, id: string) =>
      readJson(
        await api.models[':id'].$delete(
          { param: { id: encodeURIComponent(id) } },
          { headers: header(version) },
        ),
        scope.signal,
      ),
    saveWebSearch: async (version: number, json: SaveWebSearchInput) =>
      readJson(
        await api['web-search'].$put({ json }, { headers: header(version) }),
        scope.signal,
      ),
    saveWorkflowModels: async (version: number, json: WorkflowModels) =>
      readJson(
        await api['workflow-models'].$put(
          { json },
          { headers: header(version) },
        ),
        scope.signal,
      ),
    saveConversationDefaults: async (
      version: number,
      json: SaveConversationDefaultsInput,
    ) =>
      readJson(
        await api['conversation-defaults'].$put(
          { json },
          { headers: header(version) },
        ),
        scope.signal,
      ),
  }
}
