import { useState } from 'react'
import { Eye, EyeOff, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  SettingsPage,
  SettingsCard,
  ConnectionStatus,
  settingsControlClass,
} from '../settings-ui'
import { cn } from '@/lib/utils'
import { AddModelDialog } from './add-model-dialog'
import type { SettingsView } from '../api'
import { formatContextWindow } from './model-options'
import { useSettingsForm } from './use-model-options'
import type { ModelEntry } from '@feynman-learn-partner/contracts'

export function ModelSettings() {
  const {
    api,
    settings,
    setSettings,
    loading,
    loadError: error,
    conflict,
    reload,
    save,
  } = useSettingsForm()
  const [addOpen, setAddOpen] = useState(false)
  const [editing, setEditing] = useState<ModelEntry | null>(null)
  const [editName, setEditName] = useState('')
  const [editContext, setEditContext] = useState('')
  const [editKey, setEditKey] = useState('')
  const [showEditKey, setShowEditKey] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionSuccess, setActionSuccess] = useState<string | null>(null)

  function reloadModels() {
    setActionError(null)
    setActionSuccess(null)
    setEditing(null)
    setEditKey('')
    setAddOpen(false)
    reload()
  }

  const recovery = conflict && (
    <Button
      type="button"
      size="lg"
      variant="outline"
      disabled={Boolean(busyId)}
      onClick={reloadModels}
    >
      重新加载
    </Button>
  )

  async function runAction(
    id: string,
    action: (version: number) => Promise<SettingsView>,
    successMessage?: string,
  ) {
    setBusyId(id)
    setActionError(null)
    setActionSuccess(null)
    try {
      await save(action)
      setEditing(null)
      setEditKey('')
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
      version =>
        api.updateModel(version, model.id, {
          displayName: model.displayName,
          contextWindow: model.contextWindow,
        }),
      `${model.modelId} 连接测试成功`,
    )
  }

  function startEdit(model: ModelEntry) {
    setEditing(model)
    setEditName(model.displayName ?? model.modelId)
    setEditContext(model.contextWindow?.toString() ?? '')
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
      editKey.trim() !== '')

  function requestEditClose() {
    if (busyId) return
    if (editDirty && !window.confirm('有未保存的修改，确定关闭吗？')) return
    setEditing(null)
  }

  async function saveEdit() {
    if (!editing || busyId || !validEditContext) return
    await runAction(editing.id, version =>
      api.updateModel(version, editing.id, {
        displayName: editName.trim(),
        contextWindow: editContext ? Number(editContext) : null,
        ...(editKey.trim() ? { apiKey: editKey } : {}),
      }),
    )
  }

  function remove(model: ModelEntry) {
    return runAction(model.id, version => api.deleteModel(version, model.id))
  }

  function deletionHint(id: string) {
    if (settings?.conversationDefaults.modelEntryId === id)
      return '默认模型不可删除，请先在会话配置中更换'
    const workflow = settings?.workflowModels
    if (
      workflow?.mode === 'custom' &&
      (workflow.outline.modelEntryId === id ||
        workflow.document.modelEntryId === id)
    )
      return '工作流正在使用此模型，请先在工作流设置中更换'
    return null
  }

  return (
    <SettingsPage
      title="模型管理"
      description="管理模型供应商与可用模型，添加后自动测试连接，测试通过才会保存。"
      action={
        <Button
          type="button"
          size="lg"
          disabled={!settings || Boolean(busyId)}
          onClick={() => setAddOpen(true)}
        >
          <Plus aria-hidden />
          添加模型
        </Button>
      }
    >
      <SettingsCard
        title="已添加的模型"
        aside={
          <span className="text-meta text-muted-foreground">
            {settings?.models.length ?? 0} 个模型
          </span>
        }
      >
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
            <Button className="w-fit" variant="outline" onClick={reloadModels}>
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
                className="flex flex-wrap items-center gap-3 py-4 first:pt-0 last:pb-0"
              >
                <div className="min-w-0 flex-1 basis-full @min-[430px]:basis-36">
                  <p className="truncate font-medium">{model.modelId}</p>
                  <p className="text-meta text-muted-foreground">
                    {model.providerName}
                    {model.displayName ? ` · ${model.displayName}` : ''}
                    {model.contextWindow
                      ? ` · ${formatContextWindow(model.contextWindow)} 上下文`
                      : ''}
                  </p>
                  {deletionHint(model.id) && (
                    <p className="text-caption text-muted-foreground">
                      {deletionHint(model.id)}
                    </p>
                  )}
                </div>
                <ConnectionStatus status={model.status} />
                <div className="ml-auto flex gap-1 @min-[430px]:ml-0">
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
                    title={deletionHint(model.id) ?? '删除'}
                    className={
                      deletionHint(model.id) ? 'cursor-not-allowed' : ''
                    }
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={busyId !== null || !!deletionHint(model.id)}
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
        {!editing && actionError && (
          <p role="alert" className="mt-3 text-meta text-destructive">
            {actionError}
          </p>
        )}
        {!editing && recovery}
        {actionSuccess && (
          <p role="status" className="mt-3 text-meta text-muted-foreground">
            {actionSuccess}
          </p>
        )}
      </SettingsCard>

      {addOpen && (
        <AddModelDialog
          open={addOpen}
          onClose={() => setAddOpen(false)}
          onSaved={setSettings}
          initial={settings}
          onReload={reloadModels}
        />
      )}

      {editing && (
        <Dialog
          open={editing !== null}
          onOpenChange={nextOpen => {
            if (!nextOpen) requestEditClose()
          }}
        >
          <DialogContent
            className="max-w-[440px] wrap-anywhere"
            showCloseButton={!busyId}
          >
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
                  className={settingsControlClass}
                  value={editName}
                  disabled={Boolean(busyId)}
                  onChange={event => setEditName(event.target.value)}
                />
              </label>
              <label className="grid gap-1.5 text-body font-medium">
                上下文窗口
                <input
                  className={settingsControlClass}
                  type="number"
                  min="1"
                  step="1"
                  value={editContext}
                  disabled={Boolean(busyId)}
                  onChange={event => setEditContext(event.target.value)}
                />
              </label>
              <label className="grid gap-1.5 text-body font-medium">
                API Key
                <div className="relative">
                  <input
                    className={cn(settingsControlClass, 'pr-10')}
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
            <DialogFooter className="flex-wrap">
              {recovery}
              <Button
                type="button"
                size="lg"
                variant="outline"
                disabled={Boolean(busyId)}
                onClick={requestEditClose}
              >
                取消
              </Button>
              <Button
                type="button"
                size="lg"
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
    </SettingsPage>
  )
}
