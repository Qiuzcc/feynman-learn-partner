import { useEffect, useState } from 'react'
import type {
  SaveSpeechInput,
  SpeechProvider,
  SpeechProviderSettings,
  SpeechSettingsResponse,
} from '@feynman-learn-partner/contracts'
import { ExternalLink, Eye, EyeOff } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import { ConversationApiError } from '@/lib/http/request'
import { cn } from '@/lib/utils'
import {
  SettingsPage,
  SettingsActions,
  SettingsFeedback,
  SettingsStatus,
  settingsCardPadding,
  settingsControlClass,
} from './settings-ui'
import { settingsApi } from './api'

export function SpeechSettings() {
  const scope = useWorkspaceScope()
  const [settings, setSettings] = useState<SpeechSettingsResponse>()
  const [editing, setEditing] = useState<SpeechProvider | null>(null)
  const [revision, setRevision] = useState(0)
  const [loadFailed, setLoadFailed] = useState(false)
  const [saving, setSaving] = useState<SpeechProvider | null>(null)
  const [result, setResult] = useState<'success' | 'conflict' | null>(null)

  useEffect(() => {
    let current = true
    void settingsApi(scope)
      .getSpeech()
      .then(next => {
        if (current && !scope.signal.aborted) setSettings(next)
      })
      .catch(() => {
        if (current && !scope.signal.aborted) setLoadFailed(true)
      })
    return () => {
      current = false
    }
  }, [scope, revision])

  function select(provider: SpeechProvider | null) {
    setEditing(provider)
    setResult(null)
  }

  function reload() {
    setEditing(null)
    setSettings(undefined)
    setLoadFailed(false)
    setRevision(value => value + 1)
  }

  async function save(input: SaveSpeechInput) {
    if (!settings || saving || scope.signal.aborted) return false
    setSaving(input.provider)
    setResult(null)
    try {
      const next = await settingsApi(scope).saveSpeech(settings.version, input)
      if (scope.signal.aborted) return false
      setSettings(next)
      setEditing(null)
      setResult('success')
      return true
    } catch (error) {
      if (scope.signal.aborted) return false
      if (
        error instanceof ConversationApiError &&
        error.status === 409 &&
        error.code !== 'identity_changed'
      ) {
        setResult('conflict')
        reload()
        return false
      }
      throw error
    } finally {
      if (!scope.signal.aborted) setSaving(null)
    }
  }

  const current = settings?.providers.find(p => p.provider === settings.active)
  const selected = editing ?? settings?.active

  return (
    <SettingsPage
      title="语音识别"
      description={
        !current
          ? '选择一家服务商，配置后即可开始语音复述。'
          : selected !== current.provider
            ? `切换前仍使用${current.displayName}，原配置会保留。`
            : '切换服务商会保留原有配置。'
      }
    >
      {loadFailed ? (
        <div role="alert" className="grid gap-3 text-meta">
          <p className="text-destructive">无法加载语音识别设置</p>
          <Button className="w-fit" variant="outline" onClick={reload}>
            重试
          </Button>
        </div>
      ) : !settings ? (
        <p role="status" className="text-meta text-muted-foreground">
          加载中…
        </p>
      ) : (
        <>
          <fieldset disabled={saving !== null} className="grid min-w-0 gap-4">
            <legend className="sr-only">选择语音识别服务商</legend>
            {settings.providers.map(preset => (
              <ProviderCard
                key={preset.provider}
                preset={preset}
                current={settings.active}
                selected={selected === preset.provider}
                onSelect={select}
                saving={saving}
                success={
                  result === 'success' && settings.active === preset.provider
                    ? '连接验证通过，语音识别设置已保存。'
                    : undefined
                }
                onClearSuccess={() => setResult(null)}
                onSave={save}
              />
            ))}
          </fieldset>
          {result === 'conflict' && (
            <p role="alert" className="text-meta text-destructive">
              设置已在其他位置更改，请核对最新配置后再保存。
            </p>
          )}
        </>
      )}
    </SettingsPage>
  )
}

function FieldHeading({
  id,
  label,
  href,
  link,
}: {
  id: string
  label: string
  href: string
  link: string
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-1">
      <label className="text-body font-medium" htmlFor={id}>
        {label}
      </label>
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 text-meta text-primary hover:underline"
      >
        {link} <ExternalLink className="size-3.5" aria-hidden />
      </a>
    </div>
  )
}

type Draft = { apiKey: string; workspaceId?: string }
type SaveSpeech = (input: SaveSpeechInput) => Promise<boolean>

function ProviderCard({
  preset,
  current,
  selected,
  saving,
  onSelect,
  onSave,
  success,
  onClearSuccess,
}: {
  success?: string
  onClearSuccess: () => void
  preset: SpeechProviderSettings
  current: SpeechProvider | null
  selected: boolean
  saving: SpeechProvider | null
  onSelect: (provider: SpeechProvider | null) => void
  onSave: SaveSpeech
}) {
  const { provider, displayName, modelLabel, configured } = preset
  const active = current === provider
  const [draft, setDraft] = useState<Draft>({ apiKey: '' })

  function cancel() {
    setDraft({ apiKey: '' })
    onSelect(null)
    document.getElementById(`speech-option-${current}`)?.focus()
  }

  return (
    <div
      className={cn(
        'min-w-0 overflow-hidden rounded-xl border bg-card transition-colors',
        selected
          ? 'border-primary ring-1 ring-primary'
          : 'hover:border-primary/50',
      )}
    >
      <label
        className={cn(
          'grid cursor-pointer grid-cols-[auto_1fr_auto] items-center gap-x-3.5 gap-y-1 has-disabled:cursor-wait hover:bg-primary/5',
          settingsCardPadding,
        )}
      >
        <input
          id={`speech-option-${provider}`}
          type="radio"
          name="speech-provider"
          value={provider}
          checked={selected}
          aria-current={active}
          aria-labelledby={`speech-${provider}`}
          aria-describedby={`speech-model-${provider}`}
          onChange={() => onSelect(provider)}
          className="row-span-2 size-4.5 cursor-pointer appearance-none rounded-full border border-muted-foreground/60 bg-card checked:border-5 checked:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        />
        <span
          id={`speech-${provider}`}
          className={cn('font-medium', selected && 'text-primary')}
        >
          {displayName}
        </span>
        <span
          id={`speech-model-${provider}`}
          className="col-span-2 col-start-2 row-start-2 text-meta text-muted-foreground @xl:col-span-1 @xl:col-start-2"
        >
          {modelLabel}
        </span>
        {(configured || active || !selected) && (
          <span
            className={cn(
              'text-meta text-muted-foreground @xl:col-span-1 @xl:col-start-3 @xl:row-span-2 @xl:row-start-1',
              configured || active
                ? 'col-start-3 row-start-1'
                : 'col-span-2 col-start-2',
            )}
          >
            {active ? (
              <SettingsStatus tone="positive">当前使用</SettingsStatus>
            ) : configured ? (
              <SettingsStatus tone="neutral">已配置</SettingsStatus>
            ) : provider === 'bailian' ? (
              'API Key 和工作空间 ID'
            ) : (
              '仅需 API Key'
            )}
          </span>
        )}
      </label>
      {selected && (
        <ProviderForm
          preset={preset}
          active={active}
          saving={saving}
          draft={draft}
          onChange={setDraft}
          onCancel={current && !active ? cancel : undefined}
          success={success}
          onClearSuccess={onClearSuccess}
          onSave={onSave}
        />
      )}
    </div>
  )
}

function verificationMessage(code: string, provider: SpeechProvider) {
  const bailian = provider === 'bailian'
  switch (code) {
    case 'speech_auth':
      return bailian
        ? '鉴权失败，请检查 API Key 是否有效，且属于所填的北京工作空间。'
        : '鉴权失败，请检查 API Key 是否有效，所属项目是否已开通小时版语音识别。'
    case 'speech_provider':
      return bailian
        ? '百炼未能启动识别，请核对北京工作空间 ID 和语音识别权限。'
        : '火山引擎未能启动识别，请确认已开通小时版语音识别，并检查可用额度。'
    case 'speech_timeout':
      return '语音服务连接超时，请稍后重试。'
    case 'speech_network':
      return bailian
        ? '无法连接百炼，请检查工作空间 ID 和服务器网络后重试。'
        : '无法连接火山引擎，请检查服务器网络后重试。'
    case 'speech_protocol':
      return '语音服务返回了异常响应，请稍后重试。'
    case 'Invalid request':
      return bailian
        ? '请检查 API Key 和工作空间 ID 的格式。'
        : '请检查 API Key 的格式。'
    default:
      return '保存失败，请检查配置和网络后重试。'
  }
}

function ProviderForm({
  preset,
  active,
  saving,
  draft,
  onChange,
  onCancel,
  onSave,
  success,
  onClearSuccess,
}: {
  success?: string
  onClearSuccess: () => void
  preset: SpeechProviderSettings
  active: boolean
  saving: SpeechProvider | null
  draft: Draft
  onChange: (draft: Draft) => void
  onCancel?: () => void
  onSave: SaveSpeech
}) {
  const { provider, configured } = preset
  const { apiKey } = draft
  const [showKey, setShowKey] = useState(false)
  const toggleLabel = showKey ? '隐藏 API Key' : '显示 API Key'
  const isBailian = preset.provider === 'bailian'
  const storedWorkspace = isBailian ? (preset.workspaceId ?? '') : ''
  const workspaceId = draft.workspaceId ?? storedWorkspace
  const changed =
    Boolean(apiKey.trim()) || workspaceId.trim() !== storedWorkspace
  const [failure, setFailure] = useState<string>()
  const keyRejected = failure === 'speech_auth'
  const disabled =
    saving !== null ||
    (active && !changed) ||
    (!configured && !apiKey.trim()) ||
    (isBailian && !workspaceId.trim())

  async function submit() {
    if (disabled) return
    setFailure(undefined)
    setShowKey(false)
    const secret = apiKey.trim() ? { apiKey: apiKey.trim() } : {}
    try {
      const saved = await onSave(
        provider === 'bailian'
          ? { provider, ...secret, workspaceId: workspaceId.trim() }
          : { provider, ...secret },
      )
      if (saved) onChange({ apiKey: '' })
    } catch (error) {
      setFailure(
        error instanceof ConversationApiError
          ? (error.code ?? 'unknown')
          : 'unknown',
      )
    }
  }

  return (
    <form
      name={provider}
      method="post"
      aria-labelledby={`speech-${provider}`}
      aria-current={active}
      className={cn('min-w-0 border-t', settingsCardPadding)}
      onChange={() => {
        setFailure(undefined)
        onClearSuccess()
      }}
      onSubmit={event => {
        event.preventDefault()
        void submit()
      }}
    >
      <div className={cn('grid min-w-0 gap-4', '@min-[620px]:grid-cols-2')}>
        <div className="grid min-w-0 content-end gap-1.5">
          <FieldHeading
            id={`key-${provider}`}
            label="API Key"
            href={preset.apiKeyUrl}
            link="获取 API Key"
          />
          <div className="relative">
            <input
              id={`key-${provider}`}
              type={showKey ? 'text' : 'password'}
              name="apiKey"
              aria-invalid={keyRejected}
              aria-describedby={keyRejected ? 'speech-save-error' : undefined}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              required={!configured}
              className={cn(
                settingsControlClass,
                'pr-10 aria-invalid:border-destructive',
              )}
              placeholder={configured ? '已配置，留空则不修改' : '输入 API Key'}
              value={apiKey}
              onChange={event =>
                onChange({ ...draft, apiKey: event.target.value })
              }
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="absolute top-1/2 right-1 -translate-y-1/2 text-muted-foreground"
              aria-label={toggleLabel}
              title={toggleLabel}
              onClick={() => setShowKey(current => !current)}
            >
              {showKey ? <EyeOff /> : <Eye />}
            </Button>
          </div>
        </div>
        {isBailian && (
          <div className="grid min-w-0 content-end gap-1.5">
            <FieldHeading
              id="bailian-workspace"
              label="工作空间 ID（北京）"
              href={preset.docsUrl}
              link="查看获取步骤"
            />
            <input
              id="bailian-workspace"
              aria-describedby="bailian-workspace-help"
              name="workspaceId"
              className={settingsControlClass}
              placeholder="输入工作空间 ID"
              required
              autoComplete="off"
              value={workspaceId}
              onChange={event =>
                onChange({ ...draft, workspaceId: event.target.value })
              }
            />
          </div>
        )}
        {isBailian ? (
          <p
            id="bailian-workspace-help"
            className="col-span-full text-meta leading-relaxed text-muted-foreground"
          >
            在百炼控制台选择「华北2（北京）」，点击右上角的业务空间，复制与 API
            Key 对应的工作空间 ID。
          </p>
        ) : (
          <a
            href={preset.docsUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 self-end justify-self-start text-meta text-primary hover:underline @min-[620px]:h-9"
          >
            开通语音识别 <ExternalLink className="size-3.5" aria-hidden />
          </a>
        )}
      </div>
      <SettingsActions
        feedback={
          <SettingsFeedback
            id={failure ? 'speech-save-error' : undefined}
            error={failure ? verificationMessage(failure, provider) : null}
            success={success}
            hint={changed && !saving ? '有未保存的更改' : undefined}
          />
        }
        secondary={
          onCancel && (
            <Button
              type="button"
              size="lg"
              variant="outline"
              onClick={onCancel}
            >
              取消更改
            </Button>
          )
        }
        primary={
          <Button
            type="submit"
            size="lg"
            disabled={disabled}
            aria-busy={saving === provider}
          >
            {saving === provider
              ? '验证中…'
              : active
                ? '保存修改'
                : configured && !changed
                  ? '切换使用'
                  : '保存并使用'}
          </Button>
        }
      />
    </form>
  )
}
