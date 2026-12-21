import { useState } from 'react'
import { ChevronDown, Info } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ProviderModelPreset } from '@/lib/http/rpc-types'
import { settingsControlClass, SettingsSelect } from './settings-ui'
import type { Platform } from './use-ai-services'

function ActivationHint({ children }: { children: string }) {
  return (
    <p className="flex items-start gap-2 text-meta text-muted-foreground">
      <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      {children}
    </p>
  )
}

export function ServiceModelPicker({
  platform,
  models,
  connectedIds,
  selectedIds,
  onChange,
}: {
  platform: Platform
  models: ProviderModelPreset[]
  connectedIds: string[]
  selectedIds: string[]
  onChange: (ids: string[]) => void
}) {
  const [query, setQuery] = useState('')
  const [family, setFamily] = useState('')
  const external = models.filter(m => m.family)
  const families = [...new Set(external.map(m => m.family!))]
  const visible = external.filter(
    m =>
      (!family || m.family === family) &&
      [m.id, m.displayName, m.family]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  const count = external.filter(m => selectedIds.includes(m.id)).length
  function option(m: ProviderModelPreset) {
    const connected = connectedIds.includes(m.id)
    const selected = selectedIds.includes(m.id)
    return (
      <label
        key={m.id}
        title={m.id}
        className={cn(
          'flex min-w-0 cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-body font-medium hover:border-primary',
          selected && 'border-primary/50 bg-primary/5 text-primary',
          connected && 'cursor-default bg-muted text-muted-foreground',
        )}
      >
        <input
          type="checkbox"
          className="size-4 shrink-0 accent-primary"
          disabled={connected}
          checked={selected || connected}
          onChange={e =>
            onChange(
              e.target.checked
                ? [...selectedIds, m.id]
                : selectedIds.filter(id => id !== m.id),
            )
          }
        />
        <span>
          {m.displayName ?? m.id}
          {m.family && (
            <small className="block text-caption font-normal text-muted-foreground">
              {m.id}
            </small>
          )}
        </span>
        {connected && <span className="text-caption">已接入</span>}
      </label>
    )
  }
  return (
    <div className="grid min-w-0 gap-2">
      {platform === 'volcengine' && (
        <ActivationHint>
          接入前，请先在火山方舟控制台开通所选模型的服务。
        </ActivationHint>
      )}
      <div className="flex flex-wrap gap-2">
        {models.filter(m => !m.family).map(option)}
      </div>
      {!!external.length && (
        <details className="group rounded-lg bg-muted/60">
          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-3 py-2 text-meta font-medium text-primary">
            第三方模型{' '}
            <span className="font-normal text-muted-foreground">
              {families.slice(0, 4).join('、')}
              {families.length > 4 ? ' 等' : ''}
            </span>
            <span className="ml-auto">
              {count ? '已选 ' + count + ' / ' : ''}共 {external.length} 个
            </span>
            <ChevronDown className="size-4 group-open:rotate-180" />
          </summary>
          <div className="grid gap-2 p-3 pt-1">
            {platform === 'bailian' && (
              <ActivationHint>
                部分第三方模型需先在阿里云百炼控制台开通，才能接入。
              </ActivationHint>
            )}
            <div className="flex flex-wrap gap-2">
              <input
                type="search"
                className={cn(settingsControlClass, 'flex-1 basis-36')}
                aria-label="筛选模型"
                placeholder="搜索模型名称或 ID"
                value={query}
                onChange={e => setQuery(e.target.value)}
              />
              <SettingsSelect
                aria-label="模型系列"
                value={family}
                onChange={e => setFamily(e.target.value)}
              >
                <option value="">全部系列</option>
                {families.map(f => (
                  <option key={f}>{f}</option>
                ))}
              </SettingsSelect>
            </div>
            <div className="grid max-h-64 gap-2 overflow-y-auto @min-[680px]:grid-cols-2">
              {visible.length ? (
                visible.map(option)
              ) : (
                <span className="text-meta">没有匹配的模型</span>
              )}
            </div>
          </div>
        </details>
      )}
    </div>
  )
}
