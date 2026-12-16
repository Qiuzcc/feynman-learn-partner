import { useCallback, useEffect, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getSettings, saveWebSearch } from './api'
import type { ModelStatus } from '@feynman-learn-partner/contracts'

const statusLabels: Record<ModelStatus, string> = {
  connected: '连接正常',
  untested: '未测试',
  error: '连接失败',
}

export function WebSearchSettings() {
  const [configured, setConfigured] = useState(false)
  const [status, setStatus] = useState<ModelStatus>('untested')
  const [lastTestedAt, setLastTestedAt] = useState<string>()
  const [lastError, setLastError] = useState<string>()
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const settings = await getSettings()
      setConfigured(settings.webSearch.apiKeyConfigured)
      setStatus(settings.webSearch.status)
      setLastTestedAt(settings.webSearch.lastTestedAt)
      setLastError(settings.webSearch.lastError)
    } catch (reason) {
      setLoadError(
        reason instanceof Error ? reason.message : '加载 Web Search 失败',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    void getSettings()
      .then(next => {
        if (active) {
          setConfigured(next.webSearch.apiKeyConfigured)
          setStatus(next.webSearch.status)
          setLastTestedAt(next.webSearch.lastTestedAt)
          setLastError(next.webSearch.lastError)
        }
      })
      .catch(reason => {
        if (active) {
          setLoadError(
            reason instanceof Error ? reason.message : '加载 Web Search 失败',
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

  async function save() {
    if ((!apiKey.trim() && !configured) || saving) return
    setSaving(true)
    setError(null)
    try {
      const settings = await saveWebSearch({ apiKey: apiKey.trim() })
      setConfigured(settings.webSearch.apiKeyConfigured)
      setStatus(settings.webSearch.status)
      setLastTestedAt(settings.webSearch.lastTestedAt)
      setLastError(settings.webSearch.lastError)
      setApiKey('')
      setShowKey(false)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '保存失败，请重试')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="mx-auto max-w-[880px]">
      <div className="mb-6">
        <h1 className="text-title font-medium">Web Search</h1>
        <p className="mt-1 text-meta text-muted-foreground">
          使用 DeepSeek 联网搜索，保存时自动测试连接。
        </p>
      </div>
      <div className="rounded-xl border bg-card p-5">
        <h2 className="font-medium">DeepSeek</h2>
        {loading ? (
          <p role="status" className="py-6 text-meta text-muted-foreground">
            加载中…
          </p>
        ) : loadError ? (
          <div role="alert" className="grid gap-3 py-6 text-meta">
            <p className="text-destructive">{loadError}</p>
            <Button
              className="w-fit"
              variant="outline"
              onClick={() => {
                setLoading(true)
                setLoadError(null)
                void load()
              }}
            >
              重试
            </Button>
          </div>
        ) : (
          <div className="mt-4 grid gap-4">
            <div className="grid gap-1.5">
              <label
                htmlFor="web-search-api-key"
                className="text-body font-medium"
              >
                API Key
              </label>
              <div className="relative">
                <input
                  id="web-search-api-key"
                  className="h-9 w-full rounded-md border bg-background px-2 pr-10"
                  type={showKey ? 'text' : 'password'}
                  autoComplete="off"
                  value={apiKey}
                  disabled={saving}
                  placeholder={
                    configured
                      ? '已配置，留空则不修改'
                      : '输入 DeepSeek API Key'
                  }
                  onChange={event => setApiKey(event.target.value)}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="absolute top-1/2 right-1 -translate-y-1/2"
                  disabled={saving}
                  aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
                  title={showKey ? '隐藏 API Key' : '显示 API Key'}
                  onClick={() => setShowKey(current => !current)}
                >
                  {showKey ? <EyeOff /> : <Eye />}
                </Button>
              </div>
            </div>
            <div className="text-meta">
              <p>
                最近状态：
                <span
                  className={
                    status === 'error' ? 'text-destructive' : 'text-foreground'
                  }
                >
                  {configured ? statusLabels[status] : '未配置'}
                </span>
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
            {error && (
              <p role="alert" className="text-meta text-destructive">
                {error}
              </p>
            )}
            <div>
              <Button
                disabled={(!apiKey.trim() && !configured) || saving}
                onClick={() => void save()}
              >
                {saving ? '保存中…' : '保存'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
