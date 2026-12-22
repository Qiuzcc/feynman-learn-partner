import { readPublicStatus } from '@/lib/http/public-services'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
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

function createStore(scope: Scope) {
  const listeners = new Set<() => void>()
  let snapshot: ModelOptions = { models: [], defaults: null, status: 'loading' }
  let generation = 0
  let version = -1

  function publish(next: ModelOptions) {
    snapshot = next
    listeners.forEach(listener => listener())
  }

  function accept(view: SettingsView) {
    if (scope.signal.aborted || view.version < version) return
    generation++
    version = view.version
    publish({
      models: view.models.filter(model => model.status === 'connected'),
      defaults: view.conversationDefaults,
      status: 'ready',
    })
  }

  function load() {
    const current = ++generation
    if (scope.kind === 'anonymous') {
      void readPublicStatus(scope.signal, scope)
        .then(status => {
          if (current !== generation || scope.signal.aborted) return
          publish({
            status: 'ready',
            models: [],
            publicName: status?.model.displayName ?? '公共模型',
            defaults: status?.model.modelEntryId
              ? {
                  modelEntryId: status.model.modelEntryId,
                  reasoningLevel: null,
                  contextUsageLimit: 200000,
                }
              : null,
          })
        })
        .catch(() => {
          if (!scope.signal.aborted)
            publish({ models: [], defaults: null, status: 'error' })
        })
      return
    }
    settingsApi(scope)
      .getSettings()
      .then(view => {
        if (current === generation) accept(view)
      })
      .catch(() => {
        if (current === generation && !scope.signal.aborted) {
          publish({ models: [], defaults: null, status: 'error' })
        }
      })
  }

  return {
    accept,
    load,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      if (!generation) load()
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

const stores = new WeakMap<Scope, ReturnType<typeof createStore>>()
function storeFor(scope: Scope) {
  let store = stores.get(scope)
  if (!store) {
    store = createStore(scope)
    stores.set(scope, store)
  }
  return store
}

export function useModelOptions(): ModelOptions {
  const scope = useWorkspaceScope()
  const store = storeFor(scope)
  return useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  )
}

export function invalidateModelOptions(scope: Scope) {
  stores.get(scope)?.load()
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
        storeFor(scope).accept(next)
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
      storeFor(scope).accept(next)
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
  storeFor(scope).accept(view)
}
