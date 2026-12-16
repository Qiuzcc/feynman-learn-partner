import { useSyncExternalStore } from 'react'

import type { ModelEntry, SettingsResponse } from '@feynman-learn-partner/contracts'

import { getSettings } from './api'

export type ModelOptions = {
  models: ModelEntry[]
  defaults: SettingsResponse['conversationDefaults'] | null
  status: 'loading' | 'ready' | 'error'
}

let snapshot: ModelOptions | null = null
let pending: Promise<void> | null = null
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach(listener => listener())
}

function load(): Promise<void> {
  pending ??= getSettings()
    .then(settings => {
      snapshot = {
        models: settings.models.filter(model => model.status === 'connected'),
        defaults: settings.conversationDefaults,
        status: 'ready',
      }
    })
    .catch(() => {
      snapshot = { models: [], defaults: null, status: 'error' }
    })
    .finally(() => {
      pending = null
      emit()
    })
  return pending
}

function getSnapshot(): ModelOptions {
  if (snapshot === null) {
    snapshot = { models: [], defaults: null, status: 'loading' }
    void load()
  }
  return snapshot
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useModelOptions(): ModelOptions {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

export function invalidateModelOptions(): void {
  snapshot = null
  emit()
}
