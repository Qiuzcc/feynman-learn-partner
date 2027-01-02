import { LoadError, LoadingSpinner } from '@/components/ui/feedback'
import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  CheckCircle2,
  ChevronRight,
  Globe,
  Info,
  MessageSquareText,
  Mic,
  RefreshCw,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ThinkingMascot } from '@/components/mascots/thinking-mascot'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import { cn } from '@/lib/utils'
import type {
  SettingsResponse as View,
  ServiceResult,
} from '@/lib/http/rpc-types'
import { RefreshWarning, SettingsCard, SettingsPage } from './settings-ui'
import { ApiKeyField } from './api-key-field'
import { BailianFields, ProviderCard, links } from './service-fields'
import { platformModelName } from './models/model-options'
import { ServiceModelPicker } from './service-model-picker'
import {
  useAiServices,
  serviceNames,
  providerNames,
  connectedIds,
  type ServiceForm,
  type Service,
} from './use-ai-services'
const services = ['models', 'speech', 'webSearch'] as const
const routes = {
  models: '/settings/models',
  speech: '/settings/speech',
  webSearch: '/settings/web-search',
} as const
function Icon({ service }: { service: Service }) {
  const Item = { models: MessageSquareText, speech: Mic, webSearch: Globe }[
    service
  ]
  return (
    <span
      className={cn(
        'grid size-10 shrink-0 place-items-center rounded-xl',
        {
          models: 'bg-primary/10 text-primary',
          speech: 'bg-violet-500/10 text-violet-500',
          webSearch: 'bg-emerald-500/10 text-emerald-600',
        }[service],
      )}
    >
      <Item className="size-5" />
    </span>
  )
}

function Overview({
  form,
  view,
  start,
}: {
  form: ServiceForm
  view: View
  start: () => void
}) {
  const groups = {
    models: view.models,
    speech: view.speechSettings.providers.filter(p => p.configured),
    webSearch: view.searchSettings.providers,
  }
  const total = services.filter(s => groups[s].length).length
  const tested = services
    .flatMap(s => groups[s].map(p => p.lastTestedAt ?? ''))
    .sort()
    .at(-1)
  return (
    <section className="overflow-hidden rounded-xl border bg-card">
      <div className="flex flex-wrap items-center gap-4 border-b bg-linear-to-r from-emerald-500/10 to-transparent p-6">
        <ThinkingMascot className="w-20" />
        <div className="flex-1 basis-48">
          <h2 className="text-title font-medium">
            {total === 3
              ? '三项服务均已接入'
              : '已接入 ' + total + ' / 3 项服务'}
          </h2>
          <p className="mt-1 text-meta text-muted-foreground">
            可继续接入其他供应商，已有选择会保留。
          </p>
        </div>
        <Button variant="outline" disabled={form.busy} onClick={start}>
          接入更多服务
        </Button>
      </div>
      <div className="divide-y px-5">
        {services.map(s => {
          const rows = groups[s]
          const current =
            s === 'speech'
              ? view.speechSettings.active
              : view.searchSettings.active
          const count = rows.filter(m => m.status === 'connected').length
          const failed = rows.filter(m => m.status === 'error').length
          const unknown = rows.length - failed - count
          return (
            <div key={s} className="flex flex-wrap items-center gap-4 py-5">
              <Icon service={s} />
              <div className="min-w-0 flex-1 basis-44">
                <h3 className="font-medium">{serviceNames[s]}</h3>
                <p className="mt-1 text-meta text-muted-foreground">
                  {s === 'models'
                    ? view.models
                        .slice(0, 3)
                        .map(platformModelName)
                        .join('、') + (view.models.length > 3 ? ' 等' : '') ||
                      '尚未接入'
                    : current
                      ? '当前使用 ' +
                        providerNames[current] +
                        ' · ' +
                        (s === 'speech'
                          ? (view.speechSettings.providers.find(
                              p => p.provider === current,
                            )?.modelLabel ?? '语音识别')
                          : current === 'bailian'
                            ? 'WebSearch + WebFetch'
                            : current === 'deepseek'
                              ? 'DeepSeek Search + Fetch'
                              : '豆包搜索 + Fetch')
                      : '尚未选用'}
                </p>
              </div>
              <div className="text-meta">
                {!!count && (
                  <span className="inline-flex items-center gap-1 text-emerald-600">
                    <CheckCircle2 className="size-4" />
                    {count}
                    {s === 'models' ? ' 个' : ' 家'}可用
                  </span>
                )}
                {!!failed && (
                  <span className="ml-2 text-destructive">
                    {failed} 项未通过
                  </span>
                )}
                {!!unknown && (
                  <span className="ml-2 text-muted-foreground">
                    {unknown} 项未测试
                  </span>
                )}
              </div>
              <Link
                to={routes[s]}
                className="ml-auto px-2 text-meta font-medium text-primary"
              >
                {s === 'models' ? '管理' : '配置'}
              </Link>
            </div>
          )
        })}
        <div className="flex flex-wrap items-center justify-between gap-3 py-4 text-meta text-muted-foreground">
          <span>
            {tested
              ? '最近测试 · ' + new Date(tested).toLocaleString()
              : '暂无测试记录'}{' '}
            · 测试可能产生费用
          </span>
          <Button
            variant="outline"
            disabled={form.busy}
            onClick={() => void form.retest()}
          >
            <RefreshCw className={form.busy ? 'animate-spin' : ''} />
            {form.busy ? '测试中…' : '重新测试'}
          </Button>
        </div>
      </div>
    </section>
  )
}

function VolcengineFields({ form }: { form: ServiceForm }) {
  const { draft, patch } = form
  const fields = [
    { service: 'models', key: 'modelKey', label: '方舟 API Key' },
    { service: 'speech', key: 'speechKey', label: '豆包语音 API Key' },
    { service: 'webSearch', key: 'searchKey', label: '豆包搜索 API Key' },
  ] as const
  const needed = fields.filter(
    f => draft[f.service] && !(f.service === 'models' && draft.modelRef),
  )
  const missing = needed.filter(f => !draft[f.key].trim()).length
  return (
    <div className="grid gap-4">
      <p className="text-meta text-muted-foreground">
        按服务分别填写，密钥不能混用。
        {missing ? '还需填写 ' + missing + ' 把密钥。' : '所需密钥已齐备。'}
      </p>
      {draft.models && draft.modelRef && (
        <p className="rounded-md bg-muted p-3 text-meta">
          已复用方舟模型连接。更换密钥请前往模型管理。
        </p>
      )}
      {needed.map(f => (
        <ApiKeyField
          key={f.key}
          provider="volcengine"
          service={f.service}
          label={f.label}
          value={draft[f.key]}
          href={links[f.service]}
          onChange={value => patch({ [f.key]: value })}
        />
      ))}
    </div>
  )
}
function Setup({
  form,
  view,
  cancel,
  setEditingForSubmission,
}: {
  setEditingForSubmission: () => void
  form: ServiceForm
  view: View
  cancel: (() => void) | undefined
}) {
  const { provider, draft, patch, busy } = form
  const preset = view.providerPresets.find(p => p.id === provider)
  if (!preset) return <p>当前服务端还未提供平台目录，请前往高级配置。</p>
  const connected = connectedIds(view, provider, draft)
  const first = preset.models.find(
    m => draft.modelIds.includes(m.id) && !connected.includes(m.id),
  )
  const name = providerNames[provider]
  const existing = {
    models: false,
    speech: view.speechSettings.providers.some(
      p => p.provider === provider && p.configured,
    ),
    webSearch: view.searchSettings.providers.some(p => p.provider === provider),
  }
  const count = services.filter(s => draft[s] && !existing[s]).length
  return (
    <form
      onSubmit={e => {
        e.preventDefault()
        if (form.canSubmit) {
          setEditingForSubmission()
          void form.submit()
        }
      }}
    >
      <fieldset disabled={busy} className="grid min-w-0 gap-4">
        <div className="grid gap-3 @min-[640px]:grid-cols-2">
          <ProviderCard
            provider="bailian"
            selected={provider === 'bailian'}
            onChange={() => form.select('bailian')}
            badge="推荐"
            note="共用 1 把密钥和 1 个工作空间 ID"
          />
          {view.providerPresets.some(
            p => p.id === 'volcengine' && p.enabled,
          ) && (
            <ProviderCard
              provider="volcengine"
              selected={provider === 'volcengine'}
              onChange={() => form.select('volcengine')}
              note="按功能分别填写，最多 3 把密钥"
            />
          )}
        </div>
        <SettingsCard
          title="选择接入的服务"
          aside={
            <span className="text-meta text-muted-foreground">
              本次接入 {count} 项
            </span>
          }
        >
          <div className="divide-y">
            {services.map(s => {
              const active =
                s === 'speech'
                  ? view.speechSettings.active
                  : view.searchSettings.active
              const note = existing[s]
                ? '已接入。可在高级配置中切换或更换密钥。'
                : !draft[s]
                  ? '本次跳过，已接入的服务不受影响。'
                  : s === 'models'
                    ? '勾选要加入可用列表的模型。' +
                      (!first
                        ? '请至少选择一个新模型。'
                        : view.conversationDefaults.modelEntryId
                          ? '保留当前会话默认模型。'
                          : '将自动把首个通过测试的模型设为会话默认模型。')
                    : '开启后，可在「' +
                      (s === 'speech' ? '语音识别' : 'Web Search') +
                      '」中选择' +
                      name +
                      '。' +
                      (active ? '保留当前选择。' : '首次接入将自动选用。')
              return (
                <div
                  key={s}
                  className="flex min-w-0 gap-3 py-4 first:pt-0 last:pb-0"
                >
                  <Icon service={s} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="text-body font-semibold">
                        {serviceNames[s]}
                      </h3>
                      {s !== 'models' && (
                        <span className="ml-auto hidden text-meta text-muted-foreground @min-[540px]:block">
                          {s === 'speech'
                            ? provider === 'bailian'
                              ? 'Fun-ASR-Realtime'
                              : '豆包语音'
                            : provider === 'bailian'
                              ? 'WebSearch + WebFetch'
                              : '豆包搜索 + Fetch'}
                        </span>
                      )}
                      {existing[s] ? (
                        <span className="text-meta text-emerald-600">
                          已接入
                        </span>
                      ) : (
                        <button
                          type="button"
                          role="switch"
                          aria-label={serviceNames[s]}
                          aria-describedby={'note-' + s}
                          aria-checked={draft[s]}
                          onClick={() => patch({ [s]: !draft[s] })}
                          className="flex h-[22px] w-[38px] shrink-0 items-center rounded-full bg-muted-foreground/40 p-0.5 aria-checked:bg-primary"
                        >
                          <span
                            className={cn(
                              'size-[18px] rounded-full bg-white transition-transform',
                              draft[s] && 'translate-x-4',
                            )}
                          />
                        </button>
                      )}
                    </div>
                    <p
                      id={'note-' + s}
                      className="mt-1 text-meta text-muted-foreground"
                    >
                      {note}
                    </p>
                    {s === 'models' && draft.models && (
                      <div className="mt-3">
                        <ServiceModelPicker
                          key={provider}
                          platform={provider}
                          models={preset.models}
                          connectedIds={connected}
                          selectedIds={draft.modelIds}
                          onChange={modelIds => patch({ modelIds })}
                        />
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </SettingsCard>
        <SettingsCard
          title={
            <>
              {name}连接{' '}
              <span className="rounded bg-muted px-2 text-caption font-normal text-muted-foreground">
                华北 2（北京）
              </span>
            </>
          }
        >
          {count > 0 ? (
            provider === 'volcengine' ? (
              <VolcengineFields form={form} />
            ) : (
              <BailianFields
                view={view}
                draft={draft}
                patch={patch}
                service="models"
              />
            )
          ) : (
            <p className="text-meta">请选择本次要接入的服务。</p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3 border-t pt-4">
            <p className="mr-auto flex items-center gap-2 text-caption text-muted-foreground">
              <Info className="size-4 shrink-0" />
              测试可能产生费用，仅保存通过的项目。
              {provider === 'bailian' &&
                draft.webSearch &&
                '首次访问可能自动开通百炼工具。'}
            </p>
            {cancel && (
              <Button type="button" variant="outline" onClick={cancel}>
                取消
              </Button>
            )}
            <Button type="submit" disabled={!form.canSubmit}>
              {busy ? '测试中…' : '测试并保存'}
            </Button>
          </div>
        </SettingsCard>
      </fieldset>
      {busy && (
        <div role="status" className="mt-3 text-meta">
          {services
            .filter(s => draft[s])
            .map(s => serviceNames[s])
            .join('、')}{' '}
          正在验证…{' '}
          <Button type="button" variant="outline" onClick={form.reload}>
            取消并刷新
          </Button>
        </div>
      )}
    </form>
  )
}
function reason(r: ServiceResult) {
  if (r.status === 'skipped') return '已接入，本次跳过'
  if (r.status === 'saved')
    return r.autoSelected
      ? r.service === 'models'
        ? '已设为会话默认模型'
        : '已自动选用'
      : '已保存'
  if (r.errorCode === 'replace_confirmation_required')
    return '请复用已有模型连接，或在模型管理中更换密钥'
  const detail =
    r.errorCode === 'timeout'
      ? '请求超时'
      : r.errorCode === 'rate_limit'
        ? '请求过于频繁'
        : '请核对密钥及开通权限'
  return (
    (r.steps
      ? r.steps.search.ok
        ? '检索通过，网页读取未通过'
        : '检索未通过，已跳过网页读取'
      : '未通过') +
    ' · ' +
    detail
  )
}
export function AiServices() {
  const form = useAiServices(useWorkspaceScope())
  const { settings: view, error, results } = form
  const [editing, setEditing] = useState(false)
  const hasAny =
    view &&
    !!(
      view.connections.length ||
      view.models.length ||
      view.searchSettings.providers.length ||
      view.speechSettings.providers.some(p => p.configured)
    )
  const overview = hasAny && !editing
  function finish() {
    form.reset()
    setEditing(false)
  }
  const failed = results.filter(r => r.status === 'failed').length
  return (
    <SettingsPage
      ready={!!view}
      title="AI 服务"
      description={
        overview
          ? '查看可用模型，以及语音识别和联网搜索当前使用的供应商。'
          : '选择供应商，开启要接入的服务。测试通过并保存后，服务将加入可用列表。'
      }
      action={
        <Link
          to="/settings/models"
          className="inline-flex flex-wrap items-center text-meta font-medium text-primary"
        >
          高级配置
          <span className="font-normal text-muted-foreground">
            （添加模型、切换搜索和语音供应商）
          </span>
          <ChevronRight className="size-4" />
        </Link>
      }
    >
      <RefreshWarning retry={form.retryRefresh} />
      {view && error && (
        <p role="alert" className="text-meta text-destructive">
          {error}{' '}
          <Button variant="outline" onClick={form.reload}>
            重试加载
          </Button>
        </p>
      )}
      {!view ? (
        error ? (
          <LoadError
            compact
            title={error}
            action="重试加载"
            retry={form.reload}
          />
        ) : (
          <LoadingSpinner label="正在加载 AI 服务…" />
        )
      ) : results.length ? (
        <SettingsCard
          title={
            (overview && !editing ? '测试结果' : '接入结果') +
            ' · ' +
            (failed ? failed + ' 项未通过' : '测试完成')
          }
        >
          <ul className="divide-y">
            {results.map((r, i) => (
              <li
                className="flex flex-wrap justify-between gap-3 py-4 text-body"
                key={i}
              >
                <strong className="min-w-0 wrap-anywhere">
                  {r.modelId ?? serviceNames[r.service]}
                  {r.retestProvider && ' · ' + r.retestProvider}
                </strong>
                <span
                  className={
                    r.status === 'failed'
                      ? 'text-destructive'
                      : 'text-muted-foreground'
                  }
                >
                  {r.retestProvider && r.status === 'saved'
                    ? '测试通过'
                    : reason(r)}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex justify-end gap-3">
            <Button variant="outline" onClick={finish}>
              {hasAny ? '查看服务概览' : '返回接入表单'}
            </Button>
            {!!failed && (!overview || editing) && (
              <Button
                onClick={() => {
                  form.retry()
                  setEditing(true)
                }}
              >
                仅重试失败项
              </Button>
            )}
          </div>
        </SettingsCard>
      ) : overview ? (
        <Overview
          form={form}
          view={view}
          start={() => {
            form.reset()
            form.begin()
            setEditing(true)
          }}
        />
      ) : (
        <Setup
          setEditingForSubmission={() => setEditing(true)}
          form={form}
          view={view}
          cancel={hasAny ? finish : undefined}
        />
      )}
    </SettingsPage>
  )
}
