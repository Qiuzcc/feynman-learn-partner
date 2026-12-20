import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useSettingsForm } from './models/use-model-options'
import {
  SettingsPage,
  SettingsCard,
  SettingsField,
  SettingsFeedback,
  SettingsFormActions,
  settingsControlClass,
  SettingsStatus,
  ConnectionStatus,
} from './settings-ui'
import { cn } from '@/lib/utils'

export function WebSearchSettings() {
  const form = useSettingsForm()
  const { loading, loadError } = form
  const {
    apiKeyConfigured: configured,
    status = 'untested',
    lastTestedAt,
    lastError,
  } = form.settings?.webSearch ?? {}
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [success, setSuccess] = useState(false)
  const disabled = saving || form.conflict || (!apiKey.trim() && !configured)

  function reset() {
    setSuccess(false)
    setApiKey('')
    setShowKey(false)
    setError(null)
  }
  function reload() {
    reset()
    form.reload()
  }

  async function save() {
    if (disabled) return
    setSuccess(false)
    setShowKey(false)
    setSaving(true)
    setError(null)
    try {
      await form.save(version =>
        form.api.saveWebSearch(version, { apiKey: apiKey.trim() }),
      )
      setApiKey('')
      setSuccess(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '保存失败，请重试')
    } finally {
      setSaving(false)
    }
  }

  return (
    <SettingsPage
      title="Web Search"
      description="使用 DeepSeek 联网搜索，保存时自动测试连接。"
    >
      <SettingsCard title="DeepSeek">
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
            onSubmit={event => {
              event.preventDefault()
              void save()
            }}
          >
            <fieldset
              disabled={saving || form.conflict}
              className="grid min-w-0 gap-4"
            >
              <SettingsField id="web-search-api-key" label="API Key">
                <div className="relative">
                  <input
                    id="web-search-api-key"
                    className={cn(settingsControlClass, 'pr-10')}
                    type={showKey ? 'text' : 'password'}
                    autoComplete="off"
                    value={apiKey}
                    placeholder={
                      configured
                        ? '已配置，留空则不修改'
                        : '输入 DeepSeek API Key'
                    }
                    onChange={event => {
                      setApiKey(event.target.value)
                      setError(null)
                      setSuccess(false)
                    }}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="absolute top-1/2 right-1 -translate-y-1/2"
                    aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
                    title={showKey ? '隐藏 API Key' : '显示 API Key'}
                    onClick={() => setShowKey(current => !current)}
                  >
                    {showKey ? <EyeOff /> : <Eye />}
                  </Button>
                </div>
              </SettingsField>
              <div className="text-meta text-muted-foreground">
                <p className="flex items-center gap-2">
                  最近状态
                  {configured ? (
                    <ConnectionStatus status={status} />
                  ) : (
                    <SettingsStatus tone="neutral">未配置</SettingsStatus>
                  )}
                </p>
                {lastTestedAt && (
                  <p className="mt-1 text-muted-foreground">
                    最近测试：{new Date(lastTestedAt).toLocaleString()}
                  </p>
                )}
                {lastError && (
                  <p className="mt-1 text-destructive">{lastError}</p>
                )}
              </div>
            </fieldset>
            <SettingsFormActions
              dirty={!!apiKey}
              saving={saving}
              disabled={disabled}
              onCancel={reset}
              onReload={form.conflict ? reload : undefined}
              feedback={
                <SettingsFeedback
                  error={error}
                  success={success ? '连接验证通过，设置已保存' : null}
                  hint={
                    apiKey.trim()
                      ? '有未保存的更改'
                      : configured
                        ? '留空将使用已有密钥重新测试连接'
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
