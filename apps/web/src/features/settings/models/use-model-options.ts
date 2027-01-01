import { useQuery } from '@tanstack/react-query'
import { getWorkspaceQueryClient } from '@/lib/workspace-query'
import {
  settingsOptions,
  acceptSettings,
  readSettings,
} from '../settings-query'
import { readPublicStatus } from '@/lib/http/public-services'
import { useEffect, useMemo, useState } from 'react'
import type { ModelEntry, SettingsResponse } from '@/lib/http/rpc-types'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import { ConversationApiError } from '@/lib/http/request'
import type { Scope } from '@/lib/workspace'
import { settingsApi, type SettingsView } from '../api'

export type ModelOptions = {
  publicName?: string
  models: ModelEntry[]
  defaults: SettingsResponse['conversationDefaults'] | null
  status: 'loading' | 'ready' | 'error'
}

function selectModels(view: SettingsView): ModelOptions {
  return {
    models: view.models.filter(model => model.status === 'connected'),
    defaults: view.conversationDefaults,
    status: 'ready',
  }
}
function publicOptions(scope: Scope) {
  return {
    queryKey: ['public-model'] as const,
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<ModelOptions> => {
      const status = await readPublicStatus(scope.signal, scope)
      return {
        status: 'ready',
        models: [],
        publicName: status?.model.displayName ?? '公共模型',
        defaults: status?.model.modelEntryId
          ? {
              modelEntryId: status.model.modelEntryId,
              reasoningLevel: null,
              contextUsageLimit: null,
            }
          : null,
      }
    },
  }
}
export function useModelOptions(): ModelOptions {
  const scope = useWorkspaceScope()
  const guest = scope.kind === 'anonymous'
  const member = useQuery({
    ...settingsOptions(scope),
    enabled: !guest,
    select: selectModels,
  })
  const shared = useQuery({ ...publicOptions(scope), enabled: guest })
  const query = guest ? shared : member
  return (
    query.data ?? {
      models: [],
      defaults: null,
      status: query.isError ? 'error' : 'loading',
    }
  )
}

export function invalidateModelOptions(scope: Scope) {
  if (scope.signal.aborted) return
  const request =
    scope.kind === 'anonymous'
      ? getWorkspaceQueryClient(scope).fetchQuery({
          ...publicOptions(scope),
          staleTime: 0,
        })
      : readSettings(scope, 'force')
  void request.catch(() => {})
}

// Form snapshots stay local: refreshing chat options must never rebase an open draft.
export function useSettingsForm(initial?: SettingsView, open = true) {
  const scope = useWorkspaceScope()
  const api = useMemo(() => settingsApi(scope), [scope])
  const [settings, setSettings] = useState(initial)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [conflict, setConflict] = useState(false)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    if (!open || (initial && !revision)) return
    let active = true
    void api
      .getSettings()
      .then(next => {
        if (!active) return
        setSettings(next)
        void acceptSettings(scope, next)
      })
      .catch(reason => {
        if (active)
          setLoadError(
            reason instanceof Error ? reason.message : '加载设置失败',
          )
      })
    return () => {
      active = false
    }
  }, [api, initial, open, revision, scope])

  function reload() {
    setConflict(false)
    setSettings(undefined)
    setLoadError(null)
    setRevision(value => value + 1)
  }

  async function save(action: (version: number) => Promise<SettingsView>) {
    if (!settings) throw new Error('设置尚未加载')
    try {
      const next = await action(settings.version)
      setSettings(next)
      void acceptSettings(scope, next)
      setConflict(false)
      return next
    } catch (reason) {
      if (
        reason instanceof ConversationApiError &&
        reason.status === 409 &&
        reason.code !== 'identity_changed'
      ) {
        setConflict(true)
        throw new Error('设置已在其他位置更改，请重新加载。', { cause: reason })
      }
      throw reason
    }
  }

  return {
    api,
    settings,
    setSettings,
    loading: !settings && !loadError,
    loadError,
    conflict,
    reload,
    save,
  }
}

export function publishSettings(scope: Scope, view: SettingsView) {
  void acceptSettings(scope, view)
}
