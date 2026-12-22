import { useMemo, useState } from 'react'
import {
  SettingsPage,
  SettingsCard,
  SettingsField,
  SettingsSelect,
  SettingsFormActions,
  SettingsFeedback,
} from './settings-ui'
import { Button } from '@/components/ui/button'
import { useSettingsForm } from './models/use-model-options'
import { reasoningLabels } from '@/lib/reasoning-labels'
import {
  DEFAULT_CONTEXT_LIMIT,
  defaultContextLimit,
  defaultReasoningLevel,
  formatContextWindow,
  getAvailableContextLimits,
  normalizeModelConfig,
  supportsReasoning,
} from './models/model-options'
import {
  CONTEXT_LIMIT_TIERS,
  type ReasoningLevel,
} from '@feynman-learn-partner/contracts'
import type { SettingsResponse } from '@/lib/http/rpc-types'

type Draft = {
  modelEntryId: string
  reasoningLevel?: ReasoningLevel
  contextUsageLimit: number | null
}

function sameDraft(a: Draft, b: Draft) {
  return (
    a.modelEntryId === b.modelEntryId &&
    a.reasoningLevel === b.reasoningLevel &&
    a.contextUsageLimit === b.contextUsageLimit
  )
}

export function ConversationSettings() {
  const form = useSettingsForm()
  const { settings, loading, loadError } = form
  const [changes, setDraft] = useState<Draft | null>(null)
  const initial: Draft = settings
    ? draftFromSettings(settings)
    : { modelEntryId: '', contextUsageLimit: null }
  const draft = changes ?? initial
  const edited = !sameDraft(draft, initial)
  const fallback =
    !!initial.modelEntryId &&
    settings?.conversationDefaults.modelEntryId !== initial.modelEntryId
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  function reset() {
    setDraft(null)
    setSuccess(null)
    setError(null)
  }

  function reload() {
    reset()
    form.reload()
  }

  const models = useMemo(
    () => settings?.models.filter(model => model.status === 'connected') ?? [],
    [settings],
  )
  const selectedModel = models.find(model => model.id === draft.modelEntryId)
  const reasoningLevels = selectedModel?.reasoningLevels ?? []
  const showReasoning = selectedModel ? supportsReasoning(selectedModel) : false
  const contextLimits = getAvailableContextLimits(
    selectedModel?.contextWindow ?? null,
  )

  const canSave =
    !!selectedModel && (edited || fallback) && !saving && !form.conflict

  function edit(next: Draft) {
    setDraft(next)
    setError(null)
    setSuccess(null)
  }

  function selectModel(modelEntryId: string) {
    const model = models.find(item => item.id === modelEntryId)
    edit({
      modelEntryId,
      reasoningLevel: model ? defaultReasoningLevel(model) : undefined,
      contextUsageLimit: model ? defaultContextLimit(model) : null,
    })
  }

  async function save() {
    if (!canSave) return
    setSaving(true)
    setError(null)
    setSuccess(null)
    try {
      await form.save(version =>
        form.api.saveConversationDefaults(version, {
          modelEntryId: draft.modelEntryId,
          ...(showReasoning ? { reasoningLevel: draft.reasoningLevel } : {}),
          contextUsageLimit: contextLimits.length
            ? (CONTEXT_LIMIT_TIERS.find(
                limit => limit === draft.contextUsageLimit,
              ) ?? null)
            : null,
        }),
      )
      setDraft(null)
      setSuccess('会话配置已保存')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '保存失败，请重试')
    } finally {
      setSaving(false)
    }
  }

  return (
    <SettingsPage
      ready={!loading && !loadError && !!settings}
      title="会话配置"
      description="设置仅应用于新建会话，不改变已有会话。"
    >
      <SettingsCard>
        {' '}
        {loading ? (
          <p role="status" className="py-6 text-meta text-muted-foreground">
            加载中…
          </p>
        ) : loadError ? (
          <div role="alert" className="grid gap-3 py-6 text-meta">
            <p className="text-destructive">{loadError}</p>
            <Button className="w-fit" variant="outline" onClick={reload}>
              重试
            </Button>
          </div>
        ) : (
          <form
            onSubmit={e => {
              e.preventDefault()
              void save()
            }}
          >
            <fieldset
              disabled={saving || form.conflict}
              className="grid min-w-0 gap-4"
            >
              <SettingsField label="默认模型" id="default-model">
                <SettingsSelect
                  id="default-model"
                  value={draft.modelEntryId}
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
                </SettingsSelect>
              </SettingsField>
              {showReasoning && (
                <SettingsField label="思考强度" id="reasoning-level">
                  <SettingsSelect
                    id="reasoning-level"
                    value={draft.reasoningLevel ?? ''}
                    onChange={event =>
                      edit({
                        ...draft,
                        reasoningLevel: event.target.value as ReasoningLevel,
                      })
                    }
                  >
                    {reasoningLevels.map(level => (
                      <option key={level} value={level}>
                        {reasoningLabels[level]}
                      </option>
                    ))}
                  </SettingsSelect>
                </SettingsField>
              )}
              {contextLimits.length > 0 && (
                <SettingsField
                  label="上下文窗口用量上限"
                  id="context-limit"
                  hint={
                    <>
                      当前模型窗口{' '}
                      {formatContextWindow(selectedModel!.contextWindow!)}
                      ，已选择{' '}
                      {formatContextWindow(
                        draft.contextUsageLimit ?? DEFAULT_CONTEXT_LIMIT,
                      )}{' '}
                      作为历史上限
                    </>
                  }
                >
                  <SettingsSelect
                    id="context-limit"
                    aria-describedby="context-limit-hint"
                    value={draft.contextUsageLimit ?? DEFAULT_CONTEXT_LIMIT}
                    onChange={event =>
                      edit({
                        ...draft,
                        contextUsageLimit: Number(event.target.value),
                      })
                    }
                  >
                    {contextLimits.map(limit => (
                      <option key={limit} value={limit}>
                        {formatContextWindow(limit)}
                      </option>
                    ))}
                  </SettingsSelect>
                </SettingsField>
              )}
              {models.length === 0 && (
                <p className="text-meta text-muted-foreground">
                  暂无已连接的模型，请先在模型管理中配置。
                </p>
              )}
            </fieldset>
            <SettingsFormActions
              dirty={edited}
              saving={saving}
              disabled={!canSave}
              onCancel={reset}
              onReload={form.conflict ? reload : undefined}
              feedback={
                <SettingsFeedback
                  error={error}
                  success={success}
                  hint={
                    edited
                      ? '有未保存的更改'
                      : fallback
                        ? '保存后将设为默认模型'
                        : undefined
                  }
                />
              }
            />
          </form>
        )}
      </SettingsCard>
    </SettingsPage>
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
  if (!model) return { modelEntryId: '', contextUsageLimit: null }
  const { reasoningLevel, contextUsageLimit } = normalizeModelConfig(model, {
    reasoningLevel:
      model.id === defaults.modelEntryId ? defaults.reasoningLevel : null,
    contextUsageLimit: defaults.contextUsageLimit,
  })
  return {
    modelEntryId: model.id,
    ...(reasoningLevel && { reasoningLevel }),
    contextUsageLimit,
  }
}
