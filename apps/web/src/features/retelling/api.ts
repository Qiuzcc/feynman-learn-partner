import { useEffect, useState } from 'react'
import type {
  AccessMode,
  FinishResult,
  Overview,
  PatchRetellingInput,
  Report,
  SessionDetail,
  SessionSummary,
  SessionView,
} from '@feynman-learn-partner/contracts'
import type {
  SettingsResponse,
  SpeechSettingsResponse,
} from '@/lib/http/rpc-types'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import { request } from '@/lib/http/request'
import { workspaceFetch } from '@/lib/http/workspace-fetch'
import type { Scope } from '@/lib/workspace'

export function retellingApi(scope: Scope) {
  const transport = workspaceFetch(scope)
  async function send<T>(path: string, init: RequestInit = {}) {
    const data = await request<T>(path, init, transport, scope.origin)
    scope.signal.throwIfAborted()
    return data
  }
  return {
    overview: (date: string, timeZone: string) =>
      send<Overview>(
        '/retellings/overview?' + new URLSearchParams({ date, timeZone }),
      ),
    history: (documentId: string) =>
      send<SessionSummary[]>(
        '/retellings/history?' + new URLSearchParams({ documentId }),
      ),
    create: (documentId: string, mode: AccessMode) =>
      send<SessionView>('/retellings', {
        method: 'POST',
        body: JSON.stringify({ documentId, mode }),
      }),
    get: (id: string) =>
      send<SessionDetail>('/retellings/' + encodeURIComponent(id)),
    assess: (id: string, transcriptVersion: number) =>
      send<Report>('/retellings/' + encodeURIComponent(id) + '/reports', {
        method: 'POST',
        body: JSON.stringify({ transcriptVersion }),
      }),
    finish: (id: string, reportId: string, transcriptVersion: number) =>
      send<FinishResult>('/retellings/' + encodeURIComponent(id) + '/finish', {
        method: 'POST',
        body: JSON.stringify({ reportId, transcriptVersion }),
      }),
    patch: (id: string, input: PatchRetellingInput) =>
      send<SessionView>('/retellings/' + encodeURIComponent(id), {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    async readiness() {
      const [speech, settings] = await Promise.all([
        send<SpeechSettingsResponse>('/settings/speech'),
        send<SettingsResponse>('/settings'),
      ])
      return {
        provider: speech.providers.find(
          p => p.provider === speech.active && p.configured,
        )?.displayName,
        model: settings.conversationDefaults.modelEntryId,
      }
    },
  }
}

type Api = ReturnType<typeof retellingApi>

export function useRetellingQuery<T>(
  load: (api: Api, key: string) => Promise<T>,
  key = '',
) {
  const scope = useWorkspaceScope()
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{
    key: string
    attempt: number
    scope: Scope
    data?: T
    failed?: boolean
  }>()
  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, scope.signal])
    const api = retellingApi({ ...scope, signal })
    void load(api, key).then(
      data => {
        if (!signal.aborted) setResult({ key, attempt, scope, data })
      },
      () => {
        if (!signal.aborted) setResult({ key, attempt, scope, failed: true })
      },
    )
    return () => controller.abort()
  }, [scope, load, key, attempt])
  const current =
    result?.key === key && result.attempt === attempt && result.scope === scope
      ? result
      : undefined
  return {
    data: current?.data,
    failed: current?.failed,
    retry: () => setAttempt(n => n + 1),
  }
}

export const loadSession = (api: Api, id: string) => api.get(id)
export const loadHistory = (api: Api, id: string) => api.history(id)
export const loadReadiness = (api: Api) => api.readiness()
export const loadOverview = (api: Api, date: string) =>
  api.overview(date, Intl.DateTimeFormat().resolvedOptions().timeZone)
