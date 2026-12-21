import { ServiceModelPicker } from '../service-model-picker'
import { BailianFields, links } from '../service-fields'
import { ApiKeyField } from '../api-key-field'
import { buildInput, initialDraft, type Draft } from '../use-ai-services'
import { useMemo, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { settingsControlClass, SettingsSelect } from '../settings-ui'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ConversationApiError } from '@/lib/http/request'
import type { SettingsView } from '../api'
import { formatContextWindow } from './model-options'
import { useSettingsForm } from './use-model-options'
import type { ModelTestResult } from '@/lib/http/rpc-types'

export type AddModelDialogProps = {
  open: boolean
  onClose: () => void
  onSaved: (settings: SettingsView) => void
  initial?: SettingsView
  onReload?: () => void
}

type Mode = 'provider' | 'custom'

export function AddModelDialog({
  open,
  onClose,
  onSaved,
  initial,
  onReload,
}: AddModelDialogProps) {
  const form = useSettingsForm(initial, open)
  const [mode, setMode] = useState<Mode>('provider')
  const [providerId, setProviderId] = useState('')
  const [selectedModels, setSelectedModels] = useState<string[]>([])
  const [baseUrl, setBaseUrl] = useState('')
  const [modelNames, setModelNames] = useState('')
  const [contextWindow, setContextWindow] = useState('')
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [draft, setDraft] = useState(() => initialDraft('bailian', initial))
  function patch(change: Partial<Draft>) {
    setDraft(d => ({ ...d, ...change }))
  }
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const { loading, loadError } = form
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [batchResults, setBatchResults] = useState<ModelTestResult[]>([])
  const connections = form.settings?.connections ?? []
  const existingModels = form.settings?.models ?? []
  const enabledPresets = useMemo(
    () => form.settings?.providerPresets.filter(preset => preset.enabled) ?? [],
    [form.settings],
  )

  function reload() {
    if (onReload) return onReload()
    setMode('provider')
    setProviderId('')
    setSelectedModels([])
    setBaseUrl('')
    setModelNames('')
    setContextWindow('')
    setApiKey('')
    setShowKey(false)
    setError(null)
    setBatchResults([])
    form.reload()
  }

  const provider = enabledPresets.find(preset => preset.id === providerId)
  const platform =
    mode === 'provider' &&
    (providerId === 'bailian' || providerId === 'volcengine')
      ? providerId
      : null
  const workspaceId =
    form.settings?.reusableConnections.find(
      c => c.connectionId === draft.connectionId,
    )?.workspaceId ?? draft.workspaceId.trim()
  const existingModelIds = new Set(
    provider
      ? existingModels
          .filter(
            model =>
              model.providerId === provider.id &&
              (platform === 'bailian'
                ? new URL(model.baseUrl).hostname.split('.')[0] === workspaceId
                : model.baseUrl === provider.baseUrl),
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
  const serviceInput =
    platform && form.settings
      ? buildInput(form.settings, platform, {
          ...draft,
          modelIds: selectedModels.filter(id => !existingModelIds.has(id)),
          speech: false,
          webSearch: false,
        })
      : null
  const valid = platform
    ? !!serviceInput
    : mode === 'provider'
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
    draft.apiKey ||
    draft.modelKey ||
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
    setDraft(
      initialDraft(
        id === 'volcengine' ? 'volcengine' : 'bailian',
        form.settings,
      ),
    )
    if (providerId) setApiKey('')
    setShowKey(false)
    setBatchResults([])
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
      if (serviceInput) {
        let failures: string[] = []
        const next = await form.save(async version => {
          const result = await form.api.connectServices(version, serviceInput)
          failures = result.results
            .filter(r => r.status === 'failed')
            .map(r => r.modelId!)
          return result.settings
        })
        onSaved(next)
        if (failures.length) {
          setSelectedModels(failures)
          setDraft(initialDraft(serviceInput.provider, next))
          setError(
            '仅保存通过的模型。以下模型未通过，请核对权限和连接密钥后重试。' +
              failures.join('、'),
          )
        } else onClose()
        return
      }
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
      const settings = await form.save(version =>
        form.api.createModels(version, input),
      )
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
      <DialogContent
        className="max-h-[90dvh] max-w-[620px] overflow-y-auto wrap-anywhere"
        showCloseButton={!saving}
      >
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
                if (
                  platform ||
                  providerId === 'bailian' ||
                  providerId === 'volcengine'
                ) {
                  setApiKey('')
                  setDraft(initialDraft('bailian', form.settings))
                }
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
              onClick={reload}
            >
              重试
            </Button>
          </div>
        ) : mode === 'provider' ? (
          <div className="grid gap-4">
            <label className="grid gap-1.5 text-body font-medium">
              供应商
              <SettingsSelect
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
              </SettingsSelect>
            </label>
            {provider && (
              <fieldset className="grid gap-2" disabled={saving}>
                <legend className="mb-1 text-body font-medium">选择模型</legend>
                {availableModelCount === 0 && (
                  <p className="text-meta text-muted-foreground">
                    该供应商下的模型均已添加
                  </p>
                )}
                {platform ? (
                  <ServiceModelPicker
                    key={platform}
                    platform={platform}
                    models={provider.models}
                    connectedIds={[...existingModelIds]}
                    selectedIds={selectedModels}
                    onChange={setSelectedModels}
                  />
                ) : (
                  provider.models.map(model => (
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
                        {model.contextWindow
                          ? formatContextWindow(model.contextWindow)
                          : ''}
                      </span>
                    </label>
                  ))
                )}
              </fieldset>
            )}
          </div>
        ) : (
          <div className="grid gap-4">
            <label className="grid gap-1.5 text-body font-medium">
              Base URL
              <input
                className={settingsControlClass}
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
                className={settingsControlClass}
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
                  className={settingsControlClass}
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
        {platform && form.settings ? (
          <fieldset disabled={saving}>
            {platform === 'bailian' ? (
              <BailianFields
                draft={draft}
                patch={patch}
                service="models"
                view={form.settings}
              />
            ) : draft.modelRef ? (
              <p>复用已保存的方舟模型密钥</p>
            ) : (
              <ApiKeyField
                provider="volcengine"
                service="models"
                href={links.models}
                value={draft.modelKey}
                onChange={modelKey => patch({ modelKey })}
              />
            )}
            <p className="mt-2 text-caption text-muted-foreground">
              测试可能产生费用。仅添加通过的模型，已有默认值保持不变。
            </p>
          </fieldset>
        ) : (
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
                className={cn(settingsControlClass, 'pr-10')}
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
        )}
        {!platform && hasStoredKey && apiKey && (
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
        <DialogFooter className="flex-wrap">
          {form.conflict && (
            <Button
              type="button"
              size="lg"
              variant="outline"
              disabled={saving}
              onClick={reload}
            >
              重新加载
            </Button>
          )}
          <Button
            size="lg"
            type="button"
            variant="outline"
            disabled={saving}
            onClick={requestClose}
          >
            取消
          </Button>
          <Button
            size="lg"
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
