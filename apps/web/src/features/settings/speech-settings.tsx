import { useEffect, useState } from 'react'
import type {
  SaveSpeechInput,
  SpeechProvider,
  SpeechProviderSettings,
  SpeechSettingsResponse,
} from '@feynman-learn-partner/contracts'
import { Check, ExternalLink } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import { ConversationApiError } from '@/lib/http/request'
import { cn } from '@/lib/utils'
import { settingsApi } from './api'

export function SpeechSettings() {
  const scope = useWorkspaceScope()
  const [settings, setSettings] = useState<SpeechSettingsResponse>()
  const [revision, setRevision] = useState(0)
  const [loadFailed, setLoadFailed] = useState(false)
  const [saving, setSaving] = useState<SpeechProvider | null>(null)
  const [message, setMessage] = useState('')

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

  function reload() {
    setSettings(undefined)
    setLoadFailed(false)
    setRevision(value => value + 1)
  }

  async function save(input: SaveSpeechInput) {
    if (!settings || saving || scope.signal.aborted) return false
    setSaving(input.provider)
    setMessage('')
    try {
      const next = await settingsApi(scope).saveSpeech(settings.version, input)
      if (scope.signal.aborted) return false
      setSettings(next)
      setMessage('语音识别设置已保存')
      return true
    } catch (error) {
      if (scope.signal.aborted) return false
      if (
        error instanceof ConversationApiError &&
        error.status === 409 &&
        error.code !== 'identity_changed'
      ) {
        setMessage('设置已在其他位置更改，请核对最新配置后再保存。')
        reload()
        return false
      }
      throw error
    } finally {
      if (!scope.signal.aborted) setSaving(null)
    }
  }

  return (
    <section className="@container mx-auto max-w-[880px]">
      <h1 className="text-title font-medium">语音识别</h1>
      <p className="mt-1 mb-6 text-meta text-muted-foreground">
        配置一家服务即可开始复述。切换服务会保留原有配置。
      </p>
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
          <div className="grid gap-4 @2xl:grid-cols-2">
            {settings.providers.map(preset => (
              <ProviderForm
                key={preset.provider}
                preset={preset}
                active={settings.active === preset.provider}
                saving={saving}
                onSave={save}
              />
            ))}
          </div>
          <p role="status" className="mt-3 text-meta text-muted-foreground">
            {message}
          </p>
        </>
      )}
    </section>
  )
}

const fieldClass =
  'h-9 w-full rounded-md border bg-background px-2 text-body focus-visible:outline-ring disabled:opacity-50'

function ProviderForm({
  preset,
  active,
  saving,
  onSave,
}: {
  preset: SpeechProviderSettings
  active: boolean
  saving: SpeechProvider | null
  onSave: (input: SaveSpeechInput) => Promise<boolean>
}) {
  const { provider, displayName, configured } = preset
  const [apiKey, setApiKey] = useState('')
  const [parameter, setParameter] = useState(
    preset.provider === 'bailian'
      ? (preset.workspaceId ?? '')
      : (preset.resourceId ?? preset.defaultResourceId),
  )
  const [failed, setFailed] = useState(false)
  const disabled =
    saving !== null || (!configured && !apiKey.trim()) || !parameter.trim()

  async function submit() {
    if (disabled) return
    setFailed(false)
    const secret = apiKey.trim() ? { apiKey: apiKey.trim() } : {}
    try {
      const saved = await onSave(
        provider === 'bailian'
          ? { provider, ...secret, workspaceId: parameter.trim() }
          : { provider, ...secret, resourceId: parameter },
      )
      if (saved) {
        setApiKey('')
        setParameter(parameter.trim())
      }
    } catch {
      setFailed(true)
    }
  }

  return (
    <form
      name={provider}
      method="post"
      aria-labelledby={`speech-${provider}`}
      aria-current={active}
      className={cn(
        'min-w-0 rounded-xl border bg-card p-5',
        active && 'border-primary/50',
      )}
      onSubmit={event => {
        event.preventDefault()
        void submit()
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={`speech-${provider}`} className="font-medium">
          {displayName}
        </h2>
        {active ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-meta text-primary">
            <Check className="size-3.5" aria-hidden /> 当前使用
          </span>
        ) : (
          <span className="text-meta text-muted-foreground">
            {configured ? '已配置' : '未配置'}
          </span>
        )}
      </div>
      <p className="mt-1 text-meta text-muted-foreground">
        {preset.modelLabel}
      </p>
      <fieldset disabled={saving !== null} className="mt-5 grid min-w-0 gap-4">
        <div className="grid gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <label
              className="text-body font-medium"
              htmlFor={`key-${provider}`}
            >
              API Key
            </label>
            <a
              href={preset.apiKeyUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-meta text-primary hover:underline"
            >
              获取 API Key <ExternalLink className="size-3.5" aria-hidden />
            </a>
          </div>
          <input
            id={`key-${provider}`}
            type="password"
            name="apiKey"
            autoComplete="off"
            required={!configured}
            className={fieldClass}
            placeholder={configured ? '已配置，留空则不修改' : '输入 API Key'}
            value={apiKey}
            onChange={event => setApiKey(event.target.value)}
          />
        </div>
        {preset.provider === 'bailian' ? (
          <label className="grid gap-1.5">
            <span className="text-body font-medium">工作空间 ID（北京）</span>
            <input
              name="workspaceId"
              className={fieldClass}
              required
              autoComplete="off"
              value={parameter}
              onChange={event => setParameter(event.target.value)}
            />
          </label>
        ) : (
          <label className="grid gap-1.5">
            <span className="text-body font-medium">资源档位</span>
            <select
              name="resourceId"
              className={fieldClass}
              value={parameter}
              onChange={event => setParameter(event.target.value)}
            >
              {preset.resourceOptions.map(option => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
          <a
            href={preset.docsUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-meta text-muted-foreground hover:underline"
          >
            官方文档 <ExternalLink className="size-3.5" aria-hidden />
          </a>
          <Button
            type="submit"
            disabled={disabled}
            variant={active ? 'outline' : 'default'}
          >
            {saving === provider ? '保存中…' : active ? '保存' : '保存并使用'}
          </Button>
        </div>
      </fieldset>
      {failed && (
        <p role="alert" className="mt-3 text-meta text-destructive">
          保存失败，请检查配置后重试。
        </p>
      )}
    </form>
  )
}
