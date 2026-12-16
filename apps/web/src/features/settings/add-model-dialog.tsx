import { useCallback, useEffect, useMemo, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { ConversationApiError } from '@/lib/request'
import { createModels, getSettings } from './api'
import { invalidateModelOptions } from './use-model-options'
import type {
  ModelConnectionSummary,
  ProviderPreset,
  SettingsResponse,
  ModelTestResult,
} from '@feynman-learn-partner/contracts'

export type AddModelDialogProps = {
  open: boolean
  onClose: () => void
  onSaved: (settings: SettingsResponse) => void
  providerPresets?: ProviderPreset[]
  connections?: ModelConnectionSummary[]
  models?: SettingsResponse['models']
}

type Mode = 'provider' | 'custom'

function formatContextWindow(value?: number) {
  return value ? `${Math.round(value / 1000)}K` : ''
}

export function AddModelDialog({
  open,
  onClose,
  onSaved,
  providerPresets,
  connections = [],
  models,
}: AddModelDialogProps) {
  const [loadedPresets, setLoadedPresets] = useState<ProviderPreset[]>([])
  const [loadedModels, setLoadedModels] = useState<SettingsResponse['models']>(
    [],
  )
  const [mode, setMode] = useState<Mode>('provider')
  const [providerId, setProviderId] = useState('')
  const [selectedModels, setSelectedModels] = useState<string[]>([])
  const [baseUrl, setBaseUrl] = useState('')
  const [modelNames, setModelNames] = useState('')
  const [contextWindow, setContextWindow] = useState('')
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [loading, setLoading] = useState(!providerPresets)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [batchResults, setBatchResults] = useState<ModelTestResult[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)

  const presets = providerPresets ?? loadedPresets
  const existingModels = models ?? loadedModels
  const enabledPresets = useMemo(
    () => presets.filter(preset => preset.enabled),
    [presets],
  )

  const loadPresets = useCallback(async () => {
    try {
      const settings = await getSettings()
      setLoadedPresets(settings.providerPresets)
      setLoadedModels(settings.models)
    } catch (reason) {
      setLoadError(reason instanceof Error ? reason.message : '加载供应商失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!open || providerPresets) return
    let active = true
    void getSettings()
      .then(next => {
        if (active) {
          setLoadedPresets(next.providerPresets)
          setLoadedModels(next.models)
        }
      })
      .catch(reason => {
        if (active) {
          setLoadError(
            reason instanceof Error ? reason.message : '加载供应商失败',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [open, providerPresets])

  const provider = enabledPresets.find(preset => preset.id === providerId)
  const existingModelIds = new Set(
    provider
      ? existingModels
          .filter(
            model =>
              model.providerId === provider.id &&
              model.baseUrl === provider.baseUrl,
          )
          .map(model => model.modelId)
      : [],
  )
  const availableModelCount =
    provider?.models.filter(model => !existingModelIds.has(model.id)).length ??
    0
  const customModels = [
    ...new Set(
      modelNames
        .split(',')
        .map(name => name.trim())
        .filter(Boolean),
    ),
  ]
  let validCustomUrl: boolean
  try {
    validCustomUrl = ['http:', 'https:'].includes(new URL(baseUrl).protocol)
  } catch {
    validCustomUrl = false
  }
  const hasStoredKey = connections.some(
    connection =>
      connection.providerId === (provider?.id ?? 'custom') &&
      connection.baseUrl === (provider?.baseUrl ?? baseUrl) &&
      connection.apiKeyConfigured,
  )
  const validContext =
    !contextWindow ||
    (Number.isInteger(Number(contextWindow)) && Number(contextWindow) > 0)
  const valid =
    mode === 'provider'
      ? Boolean(
          provider &&
          selectedModels.some(modelId => !existingModelIds.has(modelId)) &&
          (apiKey.trim() || hasStoredKey),
        )
      : Boolean(
          validCustomUrl &&
          customModels.length > 0 &&
          validContext &&
          (apiKey.trim() || hasStoredKey),
        )
  const dirty = Boolean(
    apiKey ||
    modelNames ||
    baseUrl ||
    contextWindow ||
    selectedModels.length > 0,
  )

  function requestClose() {
    if (saving) return
    if (dirty && !window.confirm('有未保存的内容，确定关闭吗？')) return
    onClose()
  }

  function selectProvider(id: string) {
    setProviderId(id)
    setSelectedModels([])
    setError(null)
  }

  async function save() {
    if (!valid || saving) return
    setSaving(true)
    setError(null)
    setBatchResults([])
    try {
      const context = contextWindow ? Number(contextWindow) : undefined
      const input =
        mode === 'provider' && provider
          ? {
              providerId: provider.id,
              providerName: provider.displayName,
              baseUrl: provider.baseUrl,
              apiKey: apiKey.trim() || undefined,
              models: selectedModels
                .filter(modelId => !existingModelIds.has(modelId))
                .map(modelId => {
                  const preset = provider.models.find(
                    candidate => candidate.id === modelId,
                  )!
                  return {
                    modelId,
                    ...(preset.contextWindow !== undefined
                      ? { contextWindow: preset.contextWindow }
                      : {}),
                    ...(preset.reasoningLevels !== undefined
                      ? { reasoningLevels: preset.reasoningLevels }
                      : {}),
                  }
                }),
            }
          : {
              providerId: 'custom',
              providerName: '自定义',
              baseUrl: baseUrl.trim(),
              apiKey: apiKey.trim() || undefined,
              models: customModels.map(modelId => ({
                modelId,
                ...(context !== undefined ? { contextWindow: context } : {}),
              })),
            }
      const settings = await createModels(input)
      invalidateModelOptions()
      onSaved(settings)
      onClose()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '保存失败，请重试')
      if (
        reason instanceof ConversationApiError &&
        Array.isArray(reason.results)
      ) {
        setBatchResults(reason.results as ModelTestResult[])
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={nextOpen => {
        if (!nextOpen) requestClose()
      }}
    >
      <DialogContent className="max-w-[620px]" showCloseButton={!saving}>
        <DialogHeader>
          <DialogTitle>添加模型</DialogTitle>
          <DialogDescription>
            保存时自动测试连接，测试通过后才会保存模型。
          </DialogDescription>
        </DialogHeader>
        <div
          className="flex gap-1 border-b"
          role="tablist"
          aria-label="添加方式"
        >
          {(['provider', 'custom'] as const).map(value => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={mode === value}
              disabled={saving}
              className="border-b-2 px-3 py-2 text-body disabled:opacity-50 aria-selected:border-primary aria-selected:font-medium"
              onClick={() => {
                setMode(value)
                setError(null)
              }}
            >
              {value === 'provider' ? '按供应商添加' : '自定义'}
            </button>
          ))}
        </div>
        {loading ? (
          <p role="status">加载中…</p>
        ) : loadError ? (
          <div role="alert" className="grid gap-3 text-meta text-destructive">
            <p>{loadError}</p>
            <Button
              type="button"
              variant="outline"
              className="w-fit"
              onClick={() => {
                setLoading(true)
                setLoadError(null)
                void loadPresets()
              }}
            >
              重试
            </Button>
          </div>
        ) : mode === 'provider' ? (
          <div className="grid gap-4">
            <label className="grid gap-1.5 text-body font-medium">
              供应商
              <select
                className="h-9 rounded-md border bg-background px-2"
                value={provider?.id ?? ''}
                disabled={saving}
                onChange={event => selectProvider(event.target.value)}
              >
                <option value="">请选择供应商</option>
                {enabledPresets.map(preset => (
                  <option key={preset.id} value={preset.id}>
                    {preset.displayName}
                  </option>
                ))}
              </select>
            </label>
            {provider && (
              <fieldset className="grid gap-2" disabled={saving}>
                <legend className="mb-1 text-body font-medium">选择模型</legend>
                {availableModelCount === 0 && (
                  <p className="text-meta text-muted-foreground">
                    该供应商下的模型均已添加
                  </p>
                )}
                {provider.models.map(model => (
                  <label
                    key={model.id}
                    className="flex items-center gap-2 rounded-md border p-2 text-body"
                  >
                    <input
                      type="checkbox"
                      checked={
                        !existingModelIds.has(model.id) &&
                        selectedModels.includes(model.id)
                      }
                      disabled={existingModelIds.has(model.id)}
                      onChange={event =>
                        setSelectedModels(current =>
                          event.target.checked
                            ? [...current, model.id]
                            : current.filter(id => id !== model.id),
                        )
                      }
                    />
                    <span>{model.id}</span>
                    {existingModelIds.has(model.id) && (
                      <span className="text-muted-foreground">已添加</span>
                    )}
                    <span className="ml-auto text-muted-foreground">
                      {formatContextWindow(model.contextWindow)}
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
          </div>
        ) : (
          <div className="grid gap-4">
            <label className="grid gap-1.5 text-body font-medium">
              Base URL
              <input
                className="h-9 rounded-md border bg-background px-2"
                value={baseUrl}
                disabled={saving}
                aria-invalid={Boolean(baseUrl) && !validCustomUrl}
                onChange={event => setBaseUrl(event.target.value)}
                placeholder="https://api.example.com/v1"
              />
            </label>
            {baseUrl && !validCustomUrl && (
              <p role="alert" className="text-meta text-destructive">
                请输入合法的 HTTP/HTTPS URL
              </p>
            )}
            <label className="grid gap-1.5 text-body font-medium">
              模型名称
              <input
                className="h-9 rounded-md border bg-background px-2"
                value={modelNames}
                disabled={saving}
                onChange={event => setModelNames(event.target.value)}
                placeholder="多个模型使用逗号分隔"
              />
            </label>
            <button
              type="button"
              className="w-fit text-meta underline"
              aria-expanded={advancedOpen}
              disabled={saving}
              onClick={() => setAdvancedOpen(current => !current)}
            >
              高级配置（可选）
            </button>
            {advancedOpen && (
              <label className="grid gap-1.5 text-body font-medium">
                上下文窗口
                <input
                  className="h-9 rounded-md border bg-background px-2"
                  type="number"
                  min="1"
                  step="1"
                  value={contextWindow}
                  disabled={saving}
                  aria-invalid={
                    Boolean(contextWindow) &&
                    (!Number.isInteger(Number(contextWindow)) ||
                      Number(contextWindow) <= 0)
                  }
                  onChange={event => setContextWindow(event.target.value)}
                  placeholder="例如 128000"
                />
              </label>
            )}
          </div>
        )}
        <div className="grid gap-1.5">
          <div className="flex items-center justify-between gap-3">
            <label
              htmlFor="add-model-api-key"
              className="text-body font-medium"
            >
              API Key
            </label>
            {mode === 'provider' && provider?.apiKeyUrl && (
              <a
                className="text-meta underline"
                href={provider.apiKeyUrl}
                target="_blank"
                rel="noreferrer"
              >
                获取 API Key
              </a>
            )}
          </div>
          <div className="relative">
            <input
              id="add-model-api-key"
              className="h-9 w-full rounded-md border bg-background px-2 pr-10"
              type={showKey ? 'text' : 'password'}
              value={apiKey}
              disabled={saving}
              autoComplete="off"
              aria-label="API Key"
              onChange={event => setApiKey(event.target.value)}
              placeholder={
                hasStoredKey ? '已配置，留空则不修改' : '请输入 API Key'
              }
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
        {hasStoredKey && apiKey && (
          <p className="text-meta text-muted-foreground">
            轮换密钥会影响此连接下的所有模型。
          </p>
        )}
        {batchResults.length > 0 && (
          <ul aria-label="逐模型测试结果" className="grid gap-1 text-meta">
            {batchResults.map(result => (
              <li
                key={result.modelId}
                className={
                  result.success ? 'text-muted-foreground' : 'text-destructive'
                }
              >
                {result.modelId}：{result.success ? '连接成功' : result.error}
              </li>
            ))}
          </ul>
        )}
        {error && (
          <p role="alert" className="text-meta text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={requestClose}
          >
            取消
          </Button>
          <Button
            type="button"
            disabled={!valid || saving || loading}
            onClick={save}
          >
            {saving ? '保存中…' : '保存模型'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
