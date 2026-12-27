import { platformModelName } from '@/features/settings/models/model-options'
import { ComposerPopover } from '@/components/assistant-ui/elements/composer-popover'
import { ModelTrigger } from '@/components/assistant-ui/elements/pure-composer'
import { useWorkspaceMasked } from '@/components/workspace/workspace-mask'
import { Popover } from '@base-ui/react/popover'
import { Check, Info, Loader2 } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'

import { CONTEXT_LIMIT_TIERS } from '@feynman-learn-partner/contracts'
import type { ReasoningLevel } from '@feynman-learn-partner/contracts'
import type {
  ConversationModelConfig,
  ConversationModelConfigInput,
} from '@/lib/http/rpc-types'
import type { ModelEntry } from '@/lib/http/rpc-types'

import { reasoningLabels } from '@/lib/reasoning-labels'
import {
  defaultContextLimit,
  defaultReasoningLevel,
  formatContextWindow,
  getAvailableContextLimits,
  normalizeModelConfig,
  supportsReasoning,
} from '@/features/settings/models/model-options'
import { cn } from '@/lib/utils'

export type ModelSelectorProps = {
  onRetry: () => void
  modelConfig: ConversationModelConfig | null
  models: ModelEntry[]
  status: 'loading' | 'ready' | 'error'
  onChange: (
    input: ConversationModelConfigInput,
  ) => Promise<{ ok: true } | { ok: false; message: string }>
}

type LocalConfig = ConversationModelConfig | null

const SEARCH_THRESHOLD = 8

function ModelDetails({
  model,
  current,
}: {
  model: ModelEntry
  current: boolean
}) {
  const name = model.displayName ?? model.modelId
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-meta font-medium" title={name}>
          {name}
        </span>
        <span className="mt-0.5 flex gap-1 text-caption text-muted-foreground">
          <span className="truncate" title={model.providerName}>
            {model.providerName}
          </span>
          {model.contextWindow ? (
            <span className="shrink-0">
              · 最大 {formatContextWindow(model.contextWindow)}
            </span>
          ) : null}
        </span>
      </span>
      {current && (
        <Check
          className="size-4 shrink-0 text-primary"
          strokeWidth={2.5}
          aria-hidden
        />
      )}
    </>
  )
}

const modelRow =
  'flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left'
const segment =
  'h-7 min-w-0 flex-1 rounded-md text-meta text-muted-foreground transition-colors enabled:hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40 aria-checked:bg-popover aria-checked:font-medium aria-checked:text-primary aria-checked:shadow-sm aria-checked:enabled:hover:text-primary dark:aria-checked:bg-primary-soft dark:aria-checked:ring-1 dark:aria-checked:ring-primary/30'

function Section({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <section className="mb-3.5 nth-2:border-t nth-2:border-border/70 nth-2:pt-3">
      <h3 className="mb-2 px-0.5 text-caption font-medium text-muted-foreground">
        {title}
      </h3>
      {children}
    </section>
  )
}

export function ModelSelector({
  onRetry,
  modelConfig,
  models,
  status,
  onChange,
}: ModelSelectorProps) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [localConfig, setLocalConfig] = useState<LocalConfig>(null)
  const [error, setError] = useState<string | null>(null)
  const [previousConfig, setPreviousConfig] = useState(modelConfig)
  const revision = useRef(0)
  const selectedRow = useRef<HTMLButtonElement>(null)
  const revealSelectedRow = useCallback((row: HTMLButtonElement | null) => {
    selectedRow.current = row
    const list = row?.parentElement
    if (!row || !list) return
    // 仅滚动模型列表，避免打开面板时带动外层对话。
    const top = row.offsetTop
    const height = row.offsetHeight
    if (
      top < list.scrollTop ||
      top + height > list.scrollTop + list.clientHeight
    ) {
      list.scrollTop = top - (list.clientHeight - height) / 2
    }
  }, [])
  if (previousConfig !== modelConfig) {
    setPreviousConfig(modelConfig)
    setLocalConfig(null)
    setError(null)
  }

  const config = localConfig ?? modelConfig
  const selected = models.find(model => model.id === config?.modelEntryId)
  const displayed = selected
    ? normalizeModelConfig(selected, {
        reasoningLevel: config?.reasoningLevel ?? null,
        contextUsageLimit: config?.contextUsageLimit ?? null,
      })
    : null
  const normalized: LocalConfig =
    selected && displayed ? { modelEntryId: selected.id, ...displayed } : null
  const availableLimits = getAvailableContextLimits(
    selected?.contextWindow ?? null,
  )
  const modelName = selected ? platformModelName(selected) : undefined
  const triggerName =
    modelName ??
    (status === 'loading'
      ? '加载中…'
      : status === 'error'
        ? '模型加载失败'
        : models.length === 0
          ? '未配置模型'
          : '选择模型')
  const filtered = models.filter(model => {
    const keyword = query.trim().toLowerCase()
    return (
      !keyword ||
      model.modelId.toLowerCase().includes(keyword) ||
      model.displayName?.toLowerCase().includes(keyword) ||
      model.providerName.toLowerCase().includes(keyword)
    )
  })

  async function change(next: ConversationModelConfig) {
    const currentRevision = ++revision.current
    setLocalConfig(next)
    setError(null)
    const result = await onChange({
      modelEntryId: next.modelEntryId,
      ...(next.reasoningLevel ? { reasoningLevel: next.reasoningLevel } : {}),
      contextUsageLimit:
        CONTEXT_LIMIT_TIERS.find(limit => limit === next.contextUsageLimit) ??
        null,
    })
    if (revision.current !== currentRevision) return
    if (!result.ok) {
      setLocalConfig(null)
      setError(result.message)
    }
  }

  function selectModel(model: ModelEntry) {
    void change({
      modelEntryId: model.id,
      reasoningLevel: defaultReasoningLevel(model) ?? null,
      contextUsageLimit: defaultContextLimit(model),
    })
  }

  function selectLevel(reasoningLevel: ReasoningLevel) {
    if (!normalized) return
    void change({ ...normalized, reasoningLevel })
  }

  function selectLimit(contextUsageLimit: number) {
    if (!normalized) return
    void change({ ...normalized, contextUsageLimit })
  }

  function modelRows() {
    return filtered.map(model => {
      const current = model.id === normalized?.modelEntryId
      if (current && models.length === 1) {
        return (
          <div key={model.id} className={cn(modelRow, 'bg-primary-soft')}>
            <ModelDetails model={model} current />
          </div>
        )
      }
      return (
        <button
          key={model.id}
          ref={open && current ? revealSelectedRow : undefined}
          type="button"
          role="radio"
          aria-checked={current}
          className={cn(
            modelRow,
            'transition-colors hover:bg-muted/70 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-checked:bg-primary-soft',
          )}
          onClick={() => selectModel(model)}
        >
          <ModelDetails model={model} current={current} />
        </button>
      )
    })
  }

  if (useWorkspaceMasked()) return null
  return (
    <Popover.Root
      open={open}
      onOpenChange={(nextOpen, details) => {
        if (
          !nextOpen &&
          details.reason !== 'outside-press' &&
          details.reason !== 'trigger-press'
        ) {
          details.cancel()
          return
        }
        if (nextOpen) setQuery('')
        setOpen(nextOpen)
      }}
    >
      <Popover.Trigger
        render={<ModelTrigger loading={status === 'loading' && !modelName} />}
      >
        {triggerName}
      </Popover.Trigger>
      <ComposerPopover
        align="start"
        initialFocus={
          models.length <= SEARCH_THRESHOLD ? selectedRow : undefined
        }
        role="dialog"
        aria-label="会话模型设置"
        className="w-80"
      >
        {status === 'loading' ? (
          <div
            role="status"
            className="text-muted-foreground flex items-center gap-2 p-2 text-meta"
          >
            <Loader2 className="size-4 animate-spin" aria-hidden />
            正在加载模型…
          </div>
        ) : models.length === 0 ? (
          <div className="p-1">
            <p className="text-meta font-medium">暂无已连接的模型</p>
            <p className="text-caption text-muted-foreground mt-1 leading-relaxed">
              请先在「AI 服务」中接入模型，再为当前会话选择模型。
            </p>
            <button
              type="button"
              className="border-border hover:bg-muted mt-3 h-8 rounded-lg border px-3 text-meta"
              onClick={() => navigate({ to: '/settings/ai-services' })}
            >
              前往 AI 服务
            </button>
          </div>
        ) : status === 'error' ? (
          <div className="p-1">
            <p role="alert" className="text-meta font-medium">
              模型加载失败
            </p>
            <p className="text-caption text-muted-foreground mt-1">
              请检查网络后重试。
            </p>
            <button
              type="button"
              className="border-border hover:bg-muted mt-3 h-8 rounded-lg border px-3 text-meta"
              onClick={onRetry}
            >
              重试
            </button>
          </div>
        ) : (
          <>
            <Section title="模型">
              {models.length > SEARCH_THRESHOLD ? (
                <input
                  type="search"
                  aria-label="搜索模型"
                  placeholder="搜索模型"
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  className="border-border bg-background mb-1 h-8 w-full rounded-lg border px-2 text-meta outline-none focus:border-primary"
                />
              ) : null}
              <div
                role="radiogroup"
                aria-label="模型"
                className="relative flex max-h-56 flex-col gap-1 overflow-y-auto scrollbar-thin"
              >
                {modelRows()}
                {filtered.length === 0 ? (
                  <p className="text-muted-foreground p-3 text-center text-meta">
                    未找到匹配的模型
                  </p>
                ) : null}
              </div>
            </Section>
            {selected && supportsReasoning(selected) ? (
              <Section title="思考强度">
                <div
                  role="radiogroup"
                  aria-label="思考强度"
                  className="flex rounded-lg bg-muted/70 p-0.5"
                >
                  {selected.reasoningLevels.map(level => (
                    <button
                      key={level}
                      type="button"
                      role="radio"
                      aria-checked={displayed?.reasoningLevel === level}
                      onClick={() => selectLevel(level)}
                      className={segment}
                    >
                      {reasoningLabels[level]}
                    </button>
                  ))}
                </div>
              </Section>
            ) : null}
            {availableLimits.length > 0 ? (
              <Section title="上下文窗口">
                <div
                  role="radiogroup"
                  aria-label="上下文窗口"
                  className="flex rounded-lg bg-muted/70 p-0.5"
                >
                  {CONTEXT_LIMIT_TIERS.map(limit => (
                    <button
                      key={limit}
                      type="button"
                      role="radio"
                      aria-checked={displayed?.contextUsageLimit === limit}
                      disabled={!availableLimits.includes(limit)}
                      onClick={() => selectLimit(limit)}
                      className={segment}
                    >
                      {formatContextWindow(limit)}
                    </button>
                  ))}
                </div>
              </Section>
            ) : null}
            <p className="flex items-start gap-1.5 px-0.5 text-caption text-muted-foreground">
              <Info className="mt-px size-3.5 shrink-0" aria-hidden />
              <span>
                仅对当前会话生效
                {selected &&
                !supportsReasoning(selected) &&
                !availableLimits.length
                  ? '。该模型不支持调整思考强度和上下文窗口'
                  : ''}
              </span>
            </p>
          </>
        )}
        {error ? (
          <p role="alert" className="text-caption text-destructive mt-2">
            {error}
          </p>
        ) : null}
      </ComposerPopover>
    </Popover.Root>
  )
}
