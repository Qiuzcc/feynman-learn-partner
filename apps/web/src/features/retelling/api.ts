import { readPublicStatus } from '@/lib/http/public-services'
import { useEffect, useState } from 'react'
import type { AccessMode } from '@feynman-learn-partner/contracts'
import type { PatchRetellingInput } from '@/lib/http/rpc-types'
import { workspaceClient, readJson } from '@/lib/http/rpc'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import type { Scope } from '@/lib/workspace'
export function retellingApi(scope: Scope) {
  const api = workspaceClient(scope)
  const sessions = api.retellings
  const session = sessions[':id']
  const param = (id: string) => ({ id: encodeURIComponent(id) })
  return {
    overview: async (date: string, timeZone: string) =>
      readJson(
        await sessions.overview.$get({ query: { date, timeZone } }),
        scope.signal,
      ),
    history: async (documentId: string) =>
      readJson(
        await sessions.history.$get({ query: { documentId } }),
        scope.signal,
      ),
    create: async (documentId: string, mode: AccessMode) =>
      readJson(
        await sessions.$post({ json: { documentId, mode } }),
        scope.signal,
      ),
    get: async (id: string) =>
      readJson(await session.$get({ param: param(id) }), scope.signal),
    assess: async (id: string, transcriptVersion: number) =>
      readJson(
        await session.reports.$post({
          param: param(id),
          json: { transcriptVersion },
        }),
        scope.signal,
      ),
    finish: async (id: string, reportId: string, transcriptVersion: number) =>
      readJson(
        await session.finish.$post({
          param: param(id),
          json: { transcriptVersion, reportId },
        }),
        scope.signal,
      ),
    patch: async (id: string, input: PatchRetellingInput) =>
      readJson(
        await session.$patch({ param: param(id), json: input }),
        scope.signal,
      ),
    async readiness() {
      if (scope.kind === 'anonymous') {
        const status = await readPublicStatus(scope.signal, scope)
        return {
          provider: status?.speech.available
            ? status.speech.displayName
            : undefined,
          model: status?.model.structuredOutput
            ? status.model.modelEntryId
            : undefined,
        }
      }
      const [speech, settings] = await Promise.all([
        api.settings.speech.$get().then(res => readJson(res, scope.signal)),
        api.settings.$get().then(res => readJson(res, scope.signal)),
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
