import { LoadError, DelayedLoading } from '@/components/ui/feedback'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { ApiKeyField } from '../api-key-field'
import { validKey } from '../use-ai-services'
import { useState } from 'react'
import { Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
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
  RefreshWarning,
  SettingsCard,
  ConnectionStatus,
  settingsControlClass,
} from '../settings-ui'

import { AddModelDialog } from './add-model-dialog'
import type { SettingsView } from '../api'
import { useSettingsForm } from './use-model-options'
import type { ModelEntry } from '@/lib/http/rpc-types'

export function ModelSettings() {
  const {
    api,
    settings,
    setSettings,
    begin,
    reset,
    retryRefresh,
    loading,
    loadError: error,
    conflict,
    reload,
    save,
  } = useSettingsForm()
  const [deleteTarget, setDeleteTarget] = useState<ModelEntry | null>(null)
  const [editConfirm, setEditConfirm] = useState<'discard' | 'replace' | null>(
    null,
  )
  const [addOpen, setAddOpen] = useState(false)
  const [editing, setEditing] = useState<ModelEntry | null>(null)
  const [editName, setEditName] = useState('')
  const [editKey, setEditKey] = useState('')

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
    if (model.providerId === 'bailian' || model.providerId === 'volcengine') {
      void runAction(
        model.id,
        async version => {
          const result = await api.manageService(version, {
            action: 'retest',
            service: 'models',
            connectionId: model.connectionId,
          })
          if (result.results.some(r => r.status === 'failed')) {
            await setSettings(result.settings)
            throw Error('该连接下有模型未通过测试。')
          }
          return result.settings
        },
        '连接测试成功',
      )
      return
    }
    void runAction(
      model.id,
      version =>
        api.updateModel(version, model.id, {
          displayName: model.displayName,
        }),
      `${model.modelId} 连接测试成功`,
    )
  }

  function startEdit(model: ModelEntry) {
    begin()
    setEditing(model)
    setEditName(model.displayName ?? model.modelId)
    setEditKey('')

    setActionError(null)
    setActionSuccess(null)
  }

  const cloud =
    editing?.providerId === 'bailian' || editing?.providerId === 'volcengine'
  const affected =
    settings?.models
      .filter(m => m.connectionId === editing?.connectionId)
      .map(m => m.modelId) ?? []
  const metadataDirty =
    editing !== null &&
    editName.trim() !== (editing.displayName ?? editing.modelId)
  const editDirty = editing !== null && (metadataDirty || editKey.trim() !== '')

  function requestEditClose() {
    if (busyId) return
    if (editDirty) return setEditConfirm('discard')
    closeEdit()
  }

  function closeEdit() {
    reset()
    setEditConfirm(null)
    setEditing(null)
    setEditKey('')
  }

  async function saveEdit() {
    if (!editing || busyId) return
    if (editKey.trim() && cloud && settings) {
      if (!validKey(editing.providerId, editKey)) return
      return setEditConfirm('replace')
    }
    await runAction(editing.id, version =>
      api.updateModel(version, editing.id, {
        displayName: editName.trim(),
        ...(editKey.trim() ? { apiKey: editKey } : {}),
      }),
    )
  }

  async function replaceKey() {
    setEditConfirm(null)
    if (!editing || busyId) return
    await runAction(
      editing.id,
      async version => {
        const result = await api.manageService(version, {
          action: 'replace',
          service: 'models',
          connectionId: editing.connectionId,
          apiKey: editKey.trim(),
          confirmedModelIds: affected,
        })
        if (result.results.some(r => r.status === 'failed'))
          throw Error('模型测试未通过，已保留原密钥。')
        return result.settings
      },
      '模型密钥已更换',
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
      ready={!loading && !error && !!settings}
      secondary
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
      <RefreshWarning retry={retryRefresh} />
      <SettingsCard
        title="已添加的模型"
        aside={
          <span className="text-meta text-muted-foreground">
            {settings?.models.length ?? 0} 个模型
          </span>
        }
      >
        {loading ? (
          <DelayedLoading>
            <div
              role="status"
              aria-label="加载模型"
              className="grid gap-3 py-3"
            >
              {[0, 1, 2].map(row => (
                <div
                  key={row}
                  className="h-12 motion-safe:animate-pulse rounded-md bg-muted"
                />
              ))}
              <span className="sr-only">加载中…</span>
            </div>
          </DelayedLoading>
        ) : error ? (
          <LoadError compact title={error} retry={reloadModels} />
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
                        begin()
                        setDeleteTarget(model)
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

      {deleteTarget && (
        <ConfirmDialog
          title="删除模型？"
          description={`将从模型列表中删除「${deleteTarget.modelId}」。`}
          destructive
          confirmLabel="删除"
          onCancel={() => {
            reset()
            setDeleteTarget(null)
          }}
          onConfirm={() => {
            setDeleteTarget(null)
            void remove(deleteTarget)
          }}
        />
      )}
      {addOpen && (
        <AddModelDialog
          open={addOpen}
          onClose={() => setAddOpen(false)}
          onSaved={reset}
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
              <ApiKeyField
                provider={editing.providerId}
                service="models"
                value={editKey}
                onChange={setEditKey}
                disabled={!!busyId}
              />
              <p className="text-caption text-muted-foreground">
                留空沿用原密钥。{cloud && editing.baseUrl}
                {cloud && ' · 只更新模型连接，不影响语音和搜索。'}
              </p>
              {editKey && (
                <p className="text-meta text-muted-foreground">
                  轮换密钥会影响此连接下的所有模型。{affected.join('、')}
                  {cloud && metadataDirty && '请将模型信息和密钥分开保存。'}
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
                  !editName.trim() ||
                  Boolean(busyId) ||
                  !!(
                    cloud &&
                    editKey.trim() &&
                    (metadataDirty || !validKey(editing.providerId, editKey))
                  )
                }
                onClick={() => void saveEdit()}
              >
                保存
              </Button>
            </DialogFooter>
            {editConfirm === 'discard' && (
              <ConfirmDialog
                title="放弃修改？"
                description="关闭后，对模型的修改将不会保存。"
                confirmLabel="放弃修改"
                destructive
                onCancel={() => setEditConfirm(null)}
                onConfirm={closeEdit}
              />
            )}
            {editConfirm === 'replace' && (
              <ConfirmDialog
                title="更换模型密钥？"
                description={`更换密钥将重新测试以下模型。全部通过后生效，其他服务不受影响。\n${affected.join('、')}`}
                confirmLabel="确认更换"
                onCancel={() => setEditConfirm(null)}
                onConfirm={replaceKey}
              />
            )}
          </DialogContent>
        </Dialog>
      )}
    </SettingsPage>
  )
}
