import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { getSettings, saveConversationDefaults } from './api'
import {
  DEFAULT_CONTEXT_LIMIT,
  getAvailableContextLimits,
} from './model-options'
import type { ReasoningLevel, SettingsResponse } from '@mastra-demo/contracts'

const reasoningLabels: Record<ReasoningLevel, string> = {
  off: '关闭',
  standard: '标准',
  deep: '深度',
}

function contextLabel(limit: number) {
  if (limit === 1_024_000) return '1M'
  return `${limit / 1000}K`
}

type Draft = {
  modelEntryId: string
  reasoningLevel?: ReasoningLevel
  contextUsageLimit: number | null
}

export function ConversationSettings() {
  const [settings, setSettings] = useState<SettingsResponse | null>(null)
  const [draft, setDraft] = useState<Draft>({
    modelEntryId: '',
    contextUsageLimit: null,
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const next = await getSettings()
      setSettings(next)
      setDraft(draftFromSettings(next))
      setSuccess(null)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '加载会话配置失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    void getSettings()
      .then(next => {
        if (active) {
          setSettings(next)
          setDraft(draftFromSettings(next))
          setSuccess(null)
        }
      })
      .catch(reason => {
        if (active) {
          setError(
            reason instanceof Error ? reason.message : '加载会话配置失败',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const models = useMemo(
    () => settings?.models.filter(model => model.status === 'connected') ?? [],
    [settings],
  )
  const selectedModel = models.find(model => model.id === draft.modelEntryId)
  const reasoningLevels = selectedModel?.reasoningLevels ?? []
  const showReasoning =
    selectedModel?.providerId !== 'custom' && reasoningLevels.length > 0
  const contextLimits = getAvailableContextLimits(
    selectedModel?.contextWindow ?? null,
  )

  function selectModel(modelEntryId: string) {
    const model = models.find(item => item.id === modelEntryId)
    const limits = getAvailableContextLimits(model?.contextWindow ?? null)
    setDraft({
      modelEntryId,
      reasoningLevel:
        model && model.providerId !== 'custom' && model.reasoningLevels.length
          ? model.reasoningLevels.includes('standard')
            ? 'standard'
            : model.reasoningLevels[0]
          : undefined,
      contextUsageLimit: limits.includes(DEFAULT_CONTEXT_LIMIT)
        ? DEFAULT_CONTEXT_LIMIT
        : null,
    })
    setError(null)
    setSuccess(null)
  }

  async function save() {
    if (!draft.modelEntryId || saving) return
    setSaving(true)
    setError(null)
    setSuccess(null)
    try {
      const next = await saveConversationDefaults({
        modelEntryId: draft.modelEntryId,
        ...(showReasoning ? { reasoningLevel: draft.reasoningLevel } : {}),
        contextUsageLimit: contextLimits.length
          ? draft.contextUsageLimit
          : null,
      })
      setSettings(next)
      setDraft(draftFromSettings(next))
      setSuccess('会话配置已保存')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '保存失败，请重试')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="mx-auto max-w-[880px]">
      <div className="mb-6">
        <h1 className="text-title font-medium">会话配置</h1>
        <p className="mt-1 text-meta text-muted-foreground">
          设置仅应用于新建会话，不改变已有会话。
        </p>
      </div>
      <div className="rounded-xl border bg-card p-5">
        {loading ? (
          <p role="status" className="py-6 text-meta text-muted-foreground">
            加载中…
          </p>
        ) : error && !settings ? (
          <div role="alert" className="grid gap-3 py-6 text-meta">
            <p className="text-destructive">{error}</p>
            <Button
              className="w-fit"
              variant="outline"
              onClick={() => {
                setLoading(true)
                setError(null)
                void load()
              }}
            >
              重试
            </Button>
          </div>
        ) : (
          <div className="grid gap-4">
            <label className="grid gap-1.5 text-body font-medium">
              默认模型
              <select
                className="h-9 rounded-md border bg-background px-2"
                value={draft.modelEntryId}
                disabled={saving}
                onChange={event => selectModel(event.target.value)}
              >
                {models.length === 0 && (
                  <option value="">请选择默认模型</option>
                )}
                {models.map(model => (
                  <option key={model.id} value={model.id}>
                    {model.providerName} · {model.modelId}
                    {model.displayName ? ` · ${model.displayName}` : ''}
                  </option>
                ))}
              </select>
            </label>
            {showReasoning && (
              <label className="grid gap-1.5 text-body font-medium">
                思考强度
                <select
                  className="h-9 rounded-md border bg-background px-2"
                  value={draft.reasoningLevel ?? 'standard'}
                  disabled={saving}
                  onChange={event =>
                    setDraft(current => ({
                      ...current,
                      reasoningLevel: event.target.value as ReasoningLevel,
                    }))
                  }
                >
                  {reasoningLevels.map(level => (
                    <option key={level} value={level}>
                      {reasoningLabels[level]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {contextLimits.length > 0 && (
              <div className="grid gap-1.5">
                <label className="grid gap-1.5 text-body font-medium">
                  上下文窗口用量上限
                  <select
                    className="h-9 rounded-md border bg-background px-2"
                    value={draft.contextUsageLimit ?? DEFAULT_CONTEXT_LIMIT}
                    disabled={saving}
                    onChange={event =>
                      setDraft(current => ({
                        ...current,
                        contextUsageLimit: Number(event.target.value),
                      }))
                    }
                  >
                    {contextLimits.map(limit => (
                      <option key={limit} value={limit}>
                        {contextLabel(limit)}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="text-meta text-muted-foreground">
                  当前模型窗口 {contextLabel(selectedModel!.contextWindow!)}
                  ，已选择{' '}
                  {contextLabel(
                    draft.contextUsageLimit ?? DEFAULT_CONTEXT_LIMIT,
                  )}{' '}
                  作为历史上限
                </p>
              </div>
            )}
            {models.length === 0 && (
              <p className="text-meta text-muted-foreground">
                暂无已连接的模型，请先在模型管理中配置。
              </p>
            )}
            {error && (
              <p role="alert" className="text-meta text-destructive">
                {error}
              </p>
            )}
            {success && (
              <p role="status" className="text-meta text-muted-foreground">
                {success}
              </p>
            )}
            <div className="flex gap-2">
              <Button
                variant="outline"
                disabled={!settings || saving}
                onClick={() => {
                  if (settings) setDraft(draftFromSettings(settings))
                  setError(null)
                  setSuccess(null)
                }}
              >
                恢复默认
              </Button>
              <Button
                disabled={!draft.modelEntryId || saving}
                onClick={() => void save()}
              >
                {saving ? '保存中…' : '保存设置'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

function draftFromSettings(settings: SettingsResponse): Draft {
  const defaults = settings.conversationDefaults
  const connectedModels = settings.models.filter(
    item => item.status === 'connected',
  )
  const model =
    connectedModels.find(item => item.id === defaults.modelEntryId) ??
    connectedModels[0]
  const limits = getAvailableContextLimits(model?.contextWindow ?? null)
  const supportsReasoning =
    model && model.providerId !== 'custom' && model.reasoningLevels.length > 0
  return {
    modelEntryId: model?.id ?? '',
    reasoningLevel: supportsReasoning
      ? model.reasoningLevels.includes(defaults.reasoningLevel)
        ? defaults.reasoningLevel
        : 'standard'
      : undefined,
    contextUsageLimit: limits.includes(defaults.contextUsageLimit ?? 0)
      ? defaults.contextUsageLimit
      : limits.includes(DEFAULT_CONTEXT_LIMIT)
        ? DEFAULT_CONTEXT_LIMIT
        : null,
  }
}
