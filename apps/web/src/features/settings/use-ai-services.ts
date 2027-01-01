import { useEffect, useRef, useState } from 'react'
import type {
  ConnectServicesInput,
  ManageServiceInput,
  ServiceResult,
  SettingsResponse as View,
} from '@/lib/http/rpc-types'
import type { Scope } from '@/lib/workspace'
import { ConversationApiError } from '@/lib/http/request'
import { settingsApi } from './api'
import { useQuery } from '@tanstack/react-query'
import { useSettingsDraft } from './use-settings-draft'
import {
  acceptSettings,
  markSettingsStale,
  readSettings,
  settingsOptions,
} from './settings-query'

export type Platform = ConnectServicesInput['provider']
type DisplayResult = ServiceResult & { retestProvider?: string }
export type Service = ServiceResult['service']
export const serviceNames = {
  models: '大语言模型',
  speech: '语音识别',
  webSearch: '联网搜索',
}
export const providerNames = {
  bailian: '阿里云百炼',
  volcengine: '火山引擎',
  deepseek: 'DeepSeek',
}
export function initialDraft(provider: Platform, view?: View) {
  const preset = view?.providerPresets.find(p => p.id === provider)
  const refs = view?.reusableConnections ?? []
  const ref = provider === 'bailian' && refs.length === 1 ? refs[0] : null
  const existing = view?.models.filter(m => m.providerId === provider) ?? []
  const first = preset?.models.find(
    m => !m.family && !existing.some(e => e.modelId === m.id),
  )
  return {
    apiKey: '',
    workspaceId: '',
    connectionId: ref?.connectionId ?? '',
    models: true,
    modelIds: first ? [first.id] : [],
    speech: !view?.speechSettings.providers.some(
      p => p.provider === provider && p.configured,
    ),
    webSearch: !view?.searchSettings.providers.some(
      p => p.provider === provider,
    ),
    modelKey: '',
    speechKey: '',
    searchKey: '',
    modelRef:
      view?.connections.find(c => c.providerId === 'volcengine')?.id ?? '',
  }
}
export type Draft = ReturnType<typeof initialDraft>
function fresh(view?: View) {
  return {
    bailian: initialDraft('bailian', view),
    volcengine: initialDraft('volcengine', view),
  }
}
export const validKey = (provider: string, key: string) =>
  !!key.trim() && !(provider === 'bailian' && /^sk-sp-/i.test(key.trim()))
export const validWorkspace = (id: string) =>
  /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(id.trim())

export function connectedIds(view: View, provider: Platform, d: Draft) {
  const ws =
    view.reusableConnections.find(r => r.connectionId === d.connectionId)
      ?.workspaceId ?? d.workspaceId.trim()
  return view.models
    .filter(
      m =>
        m.providerId === provider &&
        (provider !== 'bailian' || m.baseUrl.startsWith('https://' + ws + '.')),
    )
    .map(m => m.modelId)
}
export function buildInput(
  view: View,
  provider: Platform,
  d: Draft,
): ConnectServicesInput | null {
  const preset = view.providerPresets.find(p => p.id === provider)
  if (!preset) return null
  const connected = connectedIds(view, provider, d)
  const modelIds = d.models
    ? preset.models
        .filter(m => d.modelIds.includes(m.id) && !connected.includes(m.id))
        .map(m => m.id)
    : []
  if (
    (d.models && !modelIds.length) ||
    (!d.models && !d.speech && !d.webSearch)
  )
    return null
  const base = { modelIds, speech: d.speech, webSearch: d.webSearch }
  if (provider === 'bailian') {
    if (
      !d.connectionId &&
      (!validKey(provider, d.apiKey) || !validWorkspace(d.workspaceId))
    )
      return null
    return {
      ...base,
      provider,
      credentials: {
        shared: d.connectionId
          ? { connectionId: d.connectionId }
          : { apiKey: d.apiKey.trim(), workspaceId: d.workspaceId.trim() },
      },
    }
  }
  if (
    (d.models && !d.modelRef && !d.modelKey.trim()) ||
    (d.speech && !d.speechKey.trim()) ||
    (d.webSearch && !d.searchKey.trim())
  )
    return null
  return {
    ...base,
    provider,
    credentials: {
      ...(d.models
        ? {
            models: d.modelRef
              ? { connectionId: d.modelRef }
              : { apiKey: d.modelKey.trim() },
          }
        : {}),
      ...(d.speech ? { speech: { apiKey: d.speechKey.trim() } } : {}),
      ...(d.webSearch ? { webSearch: { apiKey: d.searchKey.trim() } } : {}),
    },
  }
}

export function useAiServices(scope: Scope) {
  const query = useQuery(settingsOptions(scope))
  const { baseline, begin, reset: release } = useSettingsDraft()
  const settings = scope.signal.aborted ? undefined : (baseline ?? query.data)
  const [provider, select] = useState<Platform>('bailian')
  const [changes, setDrafts] = useState<ReturnType<typeof fresh>>()
  const drafts = changes ?? fresh(settings)
  const [results, setResults] = useState<DisplayResult[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const draft = drafts[provider]
  const input = settings ? buildInput(settings, provider, draft) : null
  function patch(change: Partial<Draft>) {
    begin(settings)
    setDrafts((all = drafts) => ({
      ...all,
      [provider]: { ...all[provider], ...change },
    }))
  }
  function reset() {
    pending.current?.abort()
    pending.current = null
    setBusy(false)
    release()
    setDrafts(undefined)
    setResults([])
    setError('')
  }
  function retryRefresh() {
    void readSettings(scope, 'force').catch(() => {})
  }
  useEffect(() => {
    function clear() {
      pending.current?.abort()
      pending.current = null
      setDrafts(undefined)
      release()
      setResults([])
      setBusy(false)
      select('bailian')
      setError('')
    }
    scope.signal.addEventListener('abort', clear)
    return () => {
      pending.current?.abort()
      pending.current = null
      scope.signal.removeEventListener('abort', clear)
    }
  }, [scope, release])
  async function send(
    request: ConnectServicesInput | ManageServiceInput | ManageServiceInput[],
  ) {
    if (!settings || pending.current || scope.signal.aborted) return
    const controller = new AbortController()
    pending.current = controller
    controller.signal.addEventListener(
      'abort',
      () => markSettingsStale(scope),
      { once: true },
    )
    const signal = AbortSignal.any([controller.signal, scope.signal])
    const api = settingsApi({ ...scope, signal })
    const retest = async (requests: ManageServiceInput[]) => {
      let latest = settings
      const reports: DisplayResult[] = []
      for (const target of requests) {
        signal.throwIfAborted()
        const report = await api.manageService(latest.version, target)
        signal.throwIfAborted()
        latest = report.settings
        await acceptSettings(scope, latest)
        const retestProvider =
          target.service === 'models'
            ? (latest.connections.find(c => c.id === target.connectionId)
                ?.providerName ?? '模型连接')
            : providerNames[target.provider]
        reports.push(...report.results.map(r => ({ ...r, retestProvider })))
      }
      return { settings: latest, results: reports }
    }
    setBusy(true)
    setError('')
    setResults([])
    try {
      const response = Array.isArray(request)
        ? await retest(request)
        : await ('action' in request
            ? api.manageService(settings.version, request)
            : api.connectServices(settings.version, request))
      if (signal.aborted) return
      const next = response.settings
      if (next.version < settings.version) throw Error('Stale response')
      if (!Array.isArray(request)) await acceptSettings(scope, next)
      if (signal.aborted) return
      release()
      setResults(response.results)
      const freshDrafts = fresh(next)
      if (!Array.isArray(request) && !('action' in request)) {
        const failed = response.results.filter(r => r.status === 'failed')
        const modelIds = failed.flatMap(r => (r.modelId ? [r.modelId] : []))
        const retryDraft = freshDrafts[provider]
        retryDraft.models = !!modelIds.length
        retryDraft.modelIds = modelIds
        retryDraft.speech = failed.some(r => r.service === 'speech')
        retryDraft.webSearch = failed.some(r => r.service === 'webSearch')
        if (provider === 'bailian') {
          const previous = settings.reusableConnections.map(c => c.connectionId)
          retryDraft.connectionId =
            next.reusableConnections.find(
              c =>
                c.connectionId === draft.connectionId ||
                !previous.includes(c.connectionId),
            )?.connectionId ?? ''
          retryDraft.workspaceId = draft.workspaceId
        }
      }
      if (response.results.some(r => r.status === 'failed')) {
        begin(next)
        setDrafts(freshDrafts)
      } else setDrafts(undefined)
      return response
    } catch (e) {
      if (signal.aborted) return
      release()
      setDrafts(undefined)
      // workspaceFetch 已触发身份复核，不能再用旧工作区重读设置。
      if (
        e instanceof ConversationApiError &&
        e.status === 409 &&
        e.code === 'identity_changed'
      )
        return
      try {
        await readSettings(scope, 'reconcile')
        if (signal.aborted) return

        setError(
          e instanceof ConversationApiError && e.status === 409
            ? '设置已在其他位置更改，已重新加载。请核对后再操作。'
            : e instanceof ConversationApiError && e.status === 400
              ? '配置无效，请核对工作空间和密钥来源。'
              : '无法确认保存结果，已重新加载。请核对已接入的服务后再操作。',
        )
      } catch {
        if (!signal.aborted) {
          setError('暂时无法确认保存结果，请重新加载。')
          markSettingsStale(scope)
        }
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null
        setBusy(false)
      }
    }
  }
  return {
    settings,
    provider,
    select,
    drafts,
    draft,
    patch,
    busy,
    error:
      error ||
      (!settings && query.isError ? '加载 AI 服务失败，请重新加载。' : ''),
    retryRefresh: query.isRefetchError && !error ? retryRefresh : undefined,
    begin: () => begin(settings),
    results,
    reset,
    canSubmit: !!input && !busy,
    reload: () => {
      reset()
      retryRefresh()
    },
    retest: () =>
      settings &&
      send([
        ...settings.connections.map(c => ({
          action: 'retest' as const,
          service: 'models' as const,
          connectionId: c.id,
        })),
        ...settings.speechSettings.providers
          .filter(p => p.configured)
          .map(p => ({
            action: 'retest' as const,
            service: 'speech' as const,
            provider: p.provider,
          })),
        ...settings.searchSettings.providers.map(p => ({
          action: 'retest' as const,
          service: 'webSearch' as const,
          provider: p.provider,
        })),
      ]),
    retry: () => setResults([]),
    submit: () => (input ? send(input) : undefined),
    manage: (request: ManageServiceInput) => send(request),
  }
}
export type ServiceForm = ReturnType<typeof useAiServices>
