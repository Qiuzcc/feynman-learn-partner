import { Globe } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { SettingsResponse } from '@/lib/http/rpc-types'
import { ApiKeyField } from './api-key-field'
import { SettingsSelect, settingsControlClass } from './settings-ui'
import {
  serviceNames,
  providerNames,
  validWorkspace,
  type Draft,
  type Service,
} from './use-ai-services'

export type Provider = keyof typeof providerNames
export const links = {
  bailian:
    'https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key',
  deepseek: 'https://platform.deepseek.com/api_keys',
  models: 'https://ark.volcengine.com/region:cn-beijing/apikey',
  speech:
    'https://console.volcengine.com/speech/new/setting/apikeys?projectName=default',
  webSearch:
    'https://docs.volcengine.com/docs/networked-search/networked-search?lang=zh',
}
export function ProviderLogo({ provider }: { provider: Provider }) {
  if (provider === 'bailian')
    return (
      <svg
        className="w-8 shrink-0 fill-[#ff6a00]"
        aria-hidden="true"
        viewBox="0 0 40 28"
      >
        <path d="M5 1h11l-2.8 4.7H6v16.6h7.2L16 27H5a5 5 0 0 1-5-5V6a5 5 0 0 1 5-5M35 1H24l2.8 4.7H34v16.6h-7.2L24 27h11a5 5 0 0 0 5-5V6a5 5 0 0 0-5-5M13 12h14v4H13z" />
      </svg>
    )
  if (provider === 'volcengine')
    return (
      <svg className="w-8 shrink-0" viewBox="0 0 38 34" aria-hidden="true">
        <path
          fill="#1664ff"
          d="M3 24 15 4a4 4 0 0 1 7 0l3 5-13 22H7a5 5 0 0 1-4-7Z"
        />
        <path fill="#39a7ff" d="m15 31 12-20 4 7-8 13Z" />
        <path fill="#165dff" d="m26 31 7-11 3 5a4 4 0 0 1-4 6z" />
      </svg>
    )
  return <Globe className="size-6 shrink-0 text-primary" />
}
export function ProviderCard({
  provider,
  selected,
  onChange,
  note,
  badge,
}: {
  provider: Provider
  selected: boolean
  onChange: () => void
  note: string
  badge?: string
}) {
  return (
    <label
      className={cn(
        'flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 has-focus-visible:ring-2',
        selected && 'border-primary bg-primary/5 ring-1 ring-primary',
      )}
    >
      <ProviderLogo provider={provider} />
      <span className="flex-1">
        <span className="flex flex-wrap items-center gap-2 text-body font-semibold">
          {providerNames[provider]}
          {badge && (
            <span
              className={cn(
                'rounded px-1.5 py-0.5 text-caption',
                badge === '当前使用'
                  ? 'bg-emerald-500/10 text-emerald-600'
                  : 'bg-primary/10 text-primary',
              )}
            >
              {badge}
            </span>
          )}
        </span>
        <span className="text-caption text-muted-foreground">{note}</span>
      </span>
      <input
        type="radio"
        name="provider"
        className="size-4 accent-primary"
        checked={selected}
        onChange={onChange}
      />
    </label>
  )
}
export function BailianFields({
  view,
  draft,
  patch,
  service,
}: {
  view: SettingsResponse
  draft: Pick<Draft, 'apiKey' | 'workspaceId' | 'connectionId'>
  patch: (d: Partial<Draft>) => void
  service: Service
}) {
  const refs = view.reusableConnections
  const invalid = draft.workspaceId && !validWorkspace(draft.workspaceId)
  return (
    <div className="@container grid gap-4">
      {!!refs.length && (
        <label className="grid gap-1.5 text-body font-medium">
          百炼凭据
          <SettingsSelect
            value={draft.connectionId}
            onChange={e =>
              patch({
                connectionId: e.target.value,
                apiKey: '',
                workspaceId: '',
              })
            }
          >
            {refs.map(ref => (
              <option key={ref.connectionId} value={ref.connectionId}>
                复用阿里云百炼 · {ref.workspaceId} ·{' '}
                {ref.services.map(s => serviceNames[s]).join('、')}
              </option>
            ))}
            <option value="">填写新密钥</option>
          </SettingsSelect>
        </label>
      )}
      {!draft.connectionId && (
        <div className="grid gap-4 @min-[500px]:grid-cols-2">
          <ApiKeyField
            provider="bailian"
            service={service}
            href={links.bailian}
            value={draft.apiKey}
            onChange={apiKey => patch({ apiKey })}
          />
          <div className="space-y-1.5 text-body font-medium">
            <div className="flex justify-between">
              <label htmlFor="workspace-id">工作空间 ID</label>
              <a
                className="text-meta text-primary"
                href="https://help.aliyun.com/zh/model-studio/obtain-the-app-id-and-workspace-id"
                rel="noreferrer"
                target="_blank"
              >
                如何获取
              </a>
            </div>
            <input
              className={settingsControlClass}
              id="workspace-id"
              type="text"
              placeholder="输入北京工作空间 ID"
              autoComplete="off"
              value={draft.workspaceId}
              onChange={e => patch({ workspaceId: e.target.value })}
              aria-invalid={!!invalid}
            />
            {invalid && (
              <p className="text-caption text-destructive">
                请填写工作空间 ID，仅限字母、数字和中间的连字符。
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
