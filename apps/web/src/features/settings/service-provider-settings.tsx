import { LoadError, LoadingSpinner } from '@/components/ui/feedback'
import { usePageReady } from '@/components/workspace/page-ready'
import { useState } from 'react'
import { Plus, Link2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import { RefreshWarning, SettingsCard } from './settings-ui'
import { ApiKeyField } from './api-key-field'
import {
  BailianFields,
  ProviderCard,
  links,
  type Provider,
} from './service-fields'
import {
  useAiServices,
  providerNames,
  serviceNames,
  validKey,
  validWorkspace,
} from './use-ai-services'

export function ServiceProviderSettings({
  service,
}: {
  service: 'speech' | 'webSearch'
}) {
  const form = useAiServices(useWorkspaceScope())
  const { settings, busy, error, results, draft, patch } = form
  const [preview, setPreview] = useState<Provider>()
  const [edit, setEdit] = useState<'add' | 'replace'>()
  const [notice, setNotice] = useState('')
  usePageReady(!!settings)
  if (!settings)
    return error ? (
      <LoadError compact title={error} retry={form.reload} />
    ) : (
      <LoadingSpinner label="正在加载服务设置…" />
    )
  const speech = service === 'speech'
  const data = speech ? settings.speechSettings : settings.searchSettings
  const active = data.active
  const existing = data.providers.filter(p => p.configured)
  const available: Provider[] = speech
    ? ['bailian', 'volcengine']
    : ['bailian', 'volcengine', 'deepseek']
  const missing = available.filter(
    p =>
      !existing.some(row => row.provider === p) &&
      (speech ||
        p === 'deepseek' ||
        settings.providerPresets.some(m => m.id === p)),
  )
  const provider = preview ?? active ?? existing[0]?.provider
  const changed = provider !== active
  const ali = provider === 'bailian'
  const canSave =
    !!provider &&
    ((ali && !!draft.connectionId) ||
      (validKey(provider, draft.apiKey) &&
        (!ali || validWorkspace(draft.workspaceId))))
  function show(next?: Provider, mode?: 'add' | 'replace') {
    form.reset()
    if (next) form.begin()
    setPreview(next)
    setEdit(mode)
    setNotice('')
    if (mode === 'replace')
      patch({
        connectionId: '',
        workspaceId:
          settings?.reusableConnections.find(r => r.services.includes(service))
            ?.workspaceId ?? '',
      })
  }
  async function submit(action: 'add' | 'replace' | 'switch' | 'retest') {
    if (!provider || busy) return
    const target = { service, provider }
    const credential =
      ali && draft.connectionId
        ? { connectionId: draft.connectionId }
        : {
            apiKey: draft.apiKey.trim(),
            ...(ali ? { workspaceId: draft.workspaceId.trim() } : {}),
          }
    const result = await form.manage(
      action === 'add' || action === 'replace'
        ? { ...target, action, credential }
        : { ...target, action },
    )
    if (!result) {
      setEdit(undefined)
      setPreview(undefined)
      return
    }
    if (result.results[0]?.status === 'saved') {
      show()
      setNotice(
        {
          switch: '已切换至' + providerNames[provider],
          retest: '连接测试通过',
          add: '已接入' + providerNames[provider],
          replace: '密钥已更换',
        }[action],
      )
    }
  }
  const failed = results.find(r => r.status === 'failed')
  return (
    <SettingsCard title={serviceNames[service] + '供应商'}>
      <RefreshWarning retry={form.retryRefresh} />
      <fieldset className="grid gap-5" disabled={busy}>
        <p className="text-meta text-muted-foreground">
          从已接入的供应商中选择一家，测试通过并保存后生效。
        </p>
        {existing.length ? (
          <div className="grid gap-3 @min-[540px]:grid-cols-2 @min-[780px]:grid-cols-3">
            {existing.map(p => (
              <ProviderCard
                key={p.provider}
                provider={p.provider}
                selected={p.provider === provider}
                badge={p.provider === active ? '当前使用' : '已接入'}
                note={
                  p.status === 'error'
                    ? '上次测试未通过'
                    : speech
                      ? p.provider === 'bailian'
                        ? 'Fun-ASR-Realtime'
                        : '豆包语音'
                      : p.provider === 'volcengine'
                        ? '豆包搜索 + Fetch'
                        : p.provider === 'deepseek'
                          ? 'DeepSeek Search + Fetch'
                          : 'WebSearch + WebFetch'
                }
                onChange={() => show(p.provider)}
              />
            ))}
          </div>
        ) : (
          <p className="text-meta">
            尚未接入{serviceNames[service]}，首次接入将自动使用。
          </p>
        )}
        {provider && (
          <div className="grid gap-4 border-t pt-5">
            <h3 className="text-body font-semibold">
              {providerNames[provider]}连接
            </h3>
            {edit ? (
              ali ? (
                <BailianFields
                  view={settings}
                  draft={draft}
                  patch={patch}
                  service={service}
                />
              ) : (
                <ApiKeyField
                  key={provider}
                  provider={provider}
                  service={service}
                  href={
                    provider === 'deepseek' ? links.deepseek : links[service]
                  }
                  value={draft.apiKey}
                  onChange={apiKey => patch({ apiKey })}
                />
              )
            ) : (
              <div className="flex items-center gap-2 rounded-lg bg-muted/60 px-3 py-2 text-meta">
                <Link2 className="size-4 text-primary" />
                使用已保存的密钥
                <button
                  type="button"
                  className="ml-auto font-medium text-primary"
                  onClick={() => show(provider, 'replace')}
                >
                  更换密钥
                </button>
              </div>
            )}
            <p className="text-meta text-muted-foreground">
              {edit === 'add'
                ? active
                  ? '仅追加该服务，保留当前选择。'
                  : '测试通过后自动选用。'
                : edit === 'replace'
                  ? '仅更新此服务，其他服务继续使用原密钥。'
                  : changed
                    ? '将切换至' +
                      providerNames[provider] +
                      '，测试失败时保留原选择。'
                    : '当前正在使用' + providerNames[provider] + '。'}{' '}
              测试可能产生费用。{!speech && ali && '首次访问可能开通百炼工具。'}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              {(changed || edit) && (
                <Button variant="outline" onClick={() => show()}>
                  取消
                </Button>
              )}
              {!edit && (
                <Button variant="outline" onClick={() => void submit('retest')}>
                  重新测试
                </Button>
              )}
              {(edit || changed) && (
                <Button
                  disabled={!!edit && !canSave}
                  onClick={() => void submit(edit ?? 'switch')}
                >
                  {busy
                    ? '测试中…'
                    : edit === 'add'
                      ? '测试并接入'
                      : edit === 'replace'
                        ? '测试并更换'
                        : '测试并切换'}
                </Button>
              )}
            </div>
          </div>
        )}
        {(failed || error) && (
          <p role="alert" className="text-meta text-destructive">
            {error ||
              (failed?.steps?.search.ok
                ? '网页读取未通过，请检查读取权限。'
                : '连接测试未通过，请核对凭据和服务权限。')}
          </p>
        )}
        {notice && (
          <p role="status" className="text-meta text-primary">
            {notice}
          </p>
        )}
        {!!missing.length && !edit && (
          <div className="flex flex-wrap items-center gap-3 border-t pt-4 text-body">
            <span>接入其他供应商</span>
            {missing.map(p => (
              <Button key={p} variant="outline" onClick={() => show(p, 'add')}>
                <Plus />
                {providerNames[p]}
              </Button>
            ))}
          </div>
        )}
      </fieldset>
    </SettingsCard>
  )
}
