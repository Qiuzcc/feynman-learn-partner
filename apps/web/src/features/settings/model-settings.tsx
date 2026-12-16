import { useCallback, useEffect, useState } from 'react'
import { Eye, EyeOff, Pencil, RefreshCw, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { AddModelDialog } from './add-model-dialog'
import { deleteModel, getSettings, updateModel } from './api'
import { invalidateModelOptions } from './use-model-options'
import type { ModelEntry, SettingsResponse } from '@feynman-learn-partner/contracts'

function formatContextWindow(value?: number) {
  return value ? `${Math.round(value / 1000)}K 上下文` : ''
}

export function ModelSettings() {
  const [settings, setSettings] = useState<SettingsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [editing, setEditing] = useState<ModelEntry | null>(null)
  const [editName, setEditName] = useState('')
  const [editContext, setEditContext] = useState('')
  const [editReasoning, setEditReasoning] = useState<
    ModelEntry['reasoningLevels']
  >([])
  const [editKey, setEditKey] = useState('')
  const [showEditKey, setShowEditKey] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionSuccess, setActionSuccess] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setSettings(await getSettings())
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '加载模型失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    void getSettings()
      .then(next => {
        if (active) setSettings(next)
      })
      .catch(reason => {
        if (active) {
          setError(reason instanceof Error ? reason.message : '加载模型失败')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  async function runAction(
    id: string,
    action: () => Promise<SettingsResponse>,
    successMessage?: string,
  ) {
    setBusyId(id)
    setActionError(null)
    setActionSuccess(null)
    try {
      const next = await action()
      invalidateModelOptions()
      setSettings(next)
      if (successMessage) setActionSuccess(successMessage)
    } catch (reason) {
      setActionError(
        reason instanceof Error ? reason.message : '操作失败，请重试',
      )
    } finally {
      setBusyId(null)
    }
  }

  function testConnection(model: ModelEntry) {
    void runAction(
      model.id,
      () =>
        updateModel(model.id, {
          displayName: model.displayName,
          contextWindow: model.contextWindow,
          reasoningLevels: model.reasoningLevels,
        }),
      `${model.modelId} 连接测试成功`,
    )
  }

  function startEdit(model: ModelEntry) {
    setEditing(model)
    setEditName(model.displayName ?? model.modelId)
    setEditContext(model.contextWindow?.toString() ?? '')
    setEditReasoning(model.reasoningLevels)
    setEditKey('')
    setShowEditKey(false)
    setActionError(null)
    setActionSuccess(null)
  }

  const validEditContext =
    !editContext ||
    (Number.isInteger(Number(editContext)) && Number(editContext) > 0)
  const editDirty =
    editing !== null &&
    (editName.trim() !== (editing.displayName ?? editing.modelId) ||
      (editContext ? Number(editContext) : null) !==
        (editing.contextWindow ?? null) ||
      [...editReasoning].sort().join(',') !==
        [...editing.reasoningLevels].sort().join(',') ||
      editKey.trim() !== '')

  function requestEditClose() {
    if (busyId) return
    if (editDirty && !window.confirm('有未保存的修改，确定关闭吗？')) return
    setEditing(null)
  }

  async function saveEdit() {
    if (!editing || busyId || !validEditContext) return
    setBusyId(editing.id)
    setActionError(null)
    setActionSuccess(null)
    try {
      setSettings(
        await updateModel(editing.id, {
          displayName: editName.trim(),
          contextWindow: editContext ? Number(editContext) : null,
          ...(editing.providerId === 'custom'
            ? {}
            : { reasoningLevels: editReasoning }),
          ...(editKey.trim() ? { apiKey: editKey } : {}),
        }),
      )
      setEditing(null)
    } catch (reason) {
      setActionError(
        reason instanceof Error ? reason.message : '保存失败，请重试',
      )
    } finally {
      setBusyId(null)
    }
  }

  async function remove(model: ModelEntry) {
    setBusyId(model.id)
    setActionError(null)
    setActionSuccess(null)
    try {
      setSettings(await deleteModel(model.id))
    } catch (reason) {
      setActionError(
        reason instanceof Error ? reason.message : '删除失败，请重试',
      )
    } finally {
      setBusyId(null)
    }
  }

  const isDefault = (id: string) =>
    settings?.conversationDefaults.modelEntryId === id

  return (
    <section className="mx-auto max-w-[880px]">
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-title font-medium">模型管理</h1>
          <p className="mt-1 text-meta text-muted-foreground">
            管理模型供应商与可用模型，添加后自动测试连接，测试通过才会保存。
          </p>
        </div>
        <Button type="button" onClick={() => setAddOpen(true)}>
          添加模型
        </Button>
      </div>
      <div className="rounded-xl border bg-card p-5">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-medium">已添加的模型</h2>
          <span className="text-meta text-muted-foreground">
            {settings?.models.length ?? 0} 个模型
          </span>
        </div>
        {loading ? (
          <div role="status" aria-label="加载模型" className="grid gap-3 py-3">
            {[0, 1, 2].map(row => (
              <div
                key={row}
                className="h-12 animate-pulse rounded-md bg-muted"
              />
            ))}
            <span className="sr-only">加载中…</span>
          </div>
        ) : error ? (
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
        ) : settings?.models.length === 0 ? (
          <p className="py-10 text-center text-meta text-muted-foreground">
            还没有添加模型
          </p>
        ) : (
          <ul className="divide-y">
            {settings?.models.map(model => (
              <li
                key={model.id}
                className="flex flex-wrap items-center gap-3 py-4"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{model.modelId}</p>
                  <p className="text-meta text-muted-foreground">
                    {model.providerName}
                    {model.displayName ? ` · ${model.displayName}` : ''}
                    {model.contextWindow
                      ? ` · ${formatContextWindow(model.contextWindow)}`
                      : ''}
                  </p>
                  {isDefault(model.id) && (
                    <p className="text-caption text-muted-foreground">
                      默认模型不可删除，请先在会话配置中更换
                    </p>
                  )}
                </div>
                <div className="flex gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={busyId !== null}
                    aria-label={`测试连接 ${model.modelId}`}
                    title="测试连接"
                    onClick={() => testConnection(model)}
                  >
                    <RefreshCw
                      className={busyId === model.id ? 'animate-spin' : ''}
                    />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={busyId !== null}
                    aria-label={`编辑 ${model.modelId}`}
                    title="编辑"
                    onClick={() => startEdit(model)}
                  >
                    <Pencil />
                  </Button>
                  <span
                    title={
                      isDefault(model.id)
                        ? '默认模型不可删除，请先在会话配置中更换'
                        : '删除'
                    }
                    className={isDefault(model.id) ? 'cursor-not-allowed' : ''}
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={busyId !== null || isDefault(model.id)}
                      aria-label={`删除 ${model.modelId}`}
                      title="删除"
                      onClick={() => {
                        if (window.confirm(`确定删除模型 ${model.modelId}？`))
                          void remove(model)
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
        {actionError && (
          <p role="alert" className="mt-3 text-meta text-destructive">
            {actionError}
          </p>
        )}
        {actionSuccess && (
          <p role="status" className="mt-3 text-meta text-muted-foreground">
            {actionSuccess}
          </p>
        )}
      </div>

      {addOpen && (
        <AddModelDialog
          open={addOpen}
          onClose={() => setAddOpen(false)}
          onSaved={() => void load()}
          providerPresets={settings?.providerPresets}
          connections={settings?.connections}
          models={settings?.models}
        />
      )}

      {editing && (
        <Dialog
          open={editing !== null}
          onOpenChange={nextOpen => {
            if (!nextOpen) requestEditClose()
          }}
        >
          <DialogContent className="max-w-[440px]" showCloseButton={!busyId}>
            <DialogHeader>
              <DialogTitle>编辑模型</DialogTitle>
              <DialogDescription>
                模型名称与能力仅影响当前模型；密钥属于连接级配置。
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4">
              <label className="grid gap-1.5 text-body font-medium">
                模型名称
                <input
                  className="h-9 rounded-md border bg-background px-2"
                  value={editName}
                  disabled={Boolean(busyId)}
                  onChange={event => setEditName(event.target.value)}
                />
              </label>
              <label className="grid gap-1.5 text-body font-medium">
                上下文窗口
                <input
                  className="h-9 rounded-md border bg-background px-2"
                  type="number"
                  min="1"
                  step="1"
                  value={editContext}
                  disabled={Boolean(busyId)}
                  onChange={event => setEditContext(event.target.value)}
                />
              </label>
              {editing.providerId !== 'custom' && (
                <fieldset className="grid gap-2">
                  <legend className="text-body font-medium">模型能力</legend>
                  <label className="flex items-center gap-2 text-body">
                    <input
                      type="checkbox"
                      checked={editReasoning.includes('off')}
                      disabled={Boolean(busyId)}
                      onChange={event =>
                        setEditReasoning(current =>
                          event.target.checked
                            ? [...current, 'off']
                            : current.filter(level => level !== 'off'),
                        )
                      }
                    />
                    关闭
                  </label>
                  <label className="flex items-center gap-2 text-body">
                    <input
                      type="checkbox"
                      checked={editReasoning.includes('standard')}
                      disabled={Boolean(busyId)}
                      onChange={event =>
                        setEditReasoning(current =>
                          event.target.checked
                            ? [...current, 'standard']
                            : current.filter(level => level !== 'standard'),
                        )
                      }
                    />
                    标准
                  </label>
                  <label className="flex items-center gap-2 text-body">
                    <input
                      type="checkbox"
                      checked={editReasoning.includes('deep')}
                      disabled={Boolean(busyId)}
                      onChange={event =>
                        setEditReasoning(current =>
                          event.target.checked
                            ? [...current, 'deep']
                            : current.filter(level => level !== 'deep'),
                        )
                      }
                    />
                    深度
                  </label>
                </fieldset>
              )}
              <label className="grid gap-1.5 text-body font-medium">
                API Key
                <div className="relative">
                  <input
                    className="h-9 w-full rounded-md border bg-background px-2 pr-10"
                    type={showEditKey ? 'text' : 'password'}
                    value={editKey}
                    disabled={Boolean(busyId)}
                    autoComplete="off"
                    aria-label="API Key"
                    placeholder="已配置，留空则不修改"
                    onChange={event => setEditKey(event.target.value)}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="absolute top-1/2 right-1 -translate-y-1/2"
                    disabled={Boolean(busyId)}
                    aria-label={showEditKey ? '隐藏 API Key' : '显示 API Key'}
                    title={showEditKey ? '隐藏 API Key' : '显示 API Key'}
                    onClick={() => setShowEditKey(current => !current)}
                  >
                    {showEditKey ? <EyeOff /> : <Eye />}
                  </Button>
                </div>
              </label>
              {editKey && (
                <p className="text-meta text-muted-foreground">
                  轮换密钥会影响此连接下的所有模型。
                </p>
              )}
              {actionError && (
                <p role="alert" className="text-meta text-destructive">
                  {actionError}
                </p>
              )}
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                disabled={Boolean(busyId)}
                onClick={requestEditClose}
              >
                取消
              </Button>
              <Button
                disabled={
                  !editName.trim() || Boolean(busyId) || !validEditContext
                }
                onClick={() => void saveEdit()}
              >
                保存
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  )
}
