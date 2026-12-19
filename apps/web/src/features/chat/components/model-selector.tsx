import { ModelTrigger } from '@/components/assistant-ui/elements/pure-composer'
import { useWorkspaceMasked } from '@/components/workspace/workspace-mask'
import { Popover } from '@base-ui/react/popover'
import { Check, Loader2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'

import { CONTEXT_LIMIT_TIERS } from '@feynman-learn-partner/contracts'
import type {
  ConversationModelConfig,
  ConversationModelConfigInput,
  ModelEntry,
  ReasoningLevel,
} from '@feynman-learn-partner/contracts'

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

function Section({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <section className="border-t border-border py-3 first:border-t-0 first:pt-0">
      <h3 className="text-caption text-muted-foreground mb-2">{title}</h3>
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
  const modelName = selected?.displayName ?? selected?.modelId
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
      contextUsageLimit: next.contextUsageLimit,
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
    return filtered.map(model => (
      <button
        key={model.id}
        type="button"
        role="radio"
        aria-checked={model.id === normalized?.modelEntryId}
        className="hover:bg-muted flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-meta"
        // eslint-disable-next-line react-hooks/refs -- handler runs only on click; the ref tracks request order
        onClick={() => selectModel(model)}
      >
        <span className="min-w-0 flex-1 truncate">
          {model.displayName ?? model.modelId}
        </span>
        <span className="text-caption text-muted-foreground shrink-0">
          {model.providerName}
          {model.contextWindow
            ? ` · ${formatContextWindow(model.contextWindow)}`
            : ''}
        </span>
        {model.id === normalized?.modelEntryId ? (
          <Check className="size-3.5 text-primary" aria-hidden />
        ) : null}
      </button>
    ))
  }

  const singleCurrent = models.length === 1 && selected?.id === models[0]?.id

  if (useWorkspaceMasked()) return null
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        render={<ModelTrigger loading={status === 'loading' && !modelName} />}
      >
        {triggerName}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          side="top"
          align="start"
          sideOffset={8}
          className="z-50"
        >
          <Popover.Popup
            role="dialog"
            aria-label="会话模型设置"
            className="bg-popover text-popover-foreground w-80 rounded-2xl border border-border p-3 shadow-lg outline-none"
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
                  请先在模型管理中添加并连接模型，再为当前会话选择模型。
                </p>
                <button
                  type="button"
                  className="border-border hover:bg-muted mt-3 h-8 rounded-lg border px-3 text-meta"
                  onClick={() => navigate({ to: '/settings/models' })}
                >
                  前往模型管理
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
                    className={cn(
                      'max-h-48 overflow-y-auto',
                      models.length > SEARCH_THRESHOLD && 'scrollbar-thin',
                    )}
                  >
                    {singleCurrent ? (
                      <div className="flex items-center gap-2 px-2 py-1.5 text-meta">
                        <span className="flex-1 truncate font-medium">
                          {modelName}
                        </span>
                        <span className="text-caption text-muted-foreground">
                          {selected?.providerName}
                          {selected?.contextWindow
                            ? ` · ${formatContextWindow(selected.contextWindow)}`
                            : ''}
                        </span>
                        <Check className="size-3.5 text-primary" aria-hidden />
                      </div>
                    ) : (
                      modelRows()
                    )}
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
                      className="bg-muted flex rounded-lg p-0.5"
                    >
                      {selected.reasoningLevels.map(level => (
                        <button
                          key={level}
                          type="button"
                          role="radio"
                          aria-checked={displayed?.reasoningLevel === level}
                          onClick={() => selectLevel(level)}
                          className={cn(
                            'text-muted-foreground h-7 flex-1 rounded-md text-meta',
                            displayed?.reasoningLevel === level &&
                              'bg-popover text-foreground font-semibold shadow-sm',
                          )}
                        >
                          {reasoningLabels[level]}
                        </button>
                      ))}
                    </div>
                  </Section>
                ) : null}
                {selected &&
                getAvailableContextLimits(selected.contextWindow ?? null)
                  .length > 0 ? (
                  <Section title="上下文窗口">
                    <div
                      role="radiogroup"
                      aria-label="上下文窗口"
                      className="bg-muted flex rounded-lg p-0.5"
                    >
                      {CONTEXT_LIMIT_TIERS.map(limit => (
                        <button
                          key={limit}
                          type="button"
                          role="radio"
                          aria-checked={displayed?.contextUsageLimit === limit}
                          disabled={
                            !getAvailableContextLimits(
                              selected.contextWindow ?? null,
                            ).includes(limit)
                          }
                          onClick={() => selectLimit(limit)}
                          className={cn(
                            'text-muted-foreground h-7 flex-1 rounded-md text-meta disabled:opacity-40',
                            displayed?.contextUsageLimit === limit &&
                              'bg-popover text-foreground font-semibold shadow-sm',
                          )}
                        >
                          {formatContextWindow(limit)}
                        </button>
                      ))}
                    </div>
                  </Section>
                ) : null}
                <p className="text-caption text-muted-foreground border-t border-border pt-2">
                  仅对当前会话生效
                  {selected &&
                  (!supportsReasoning(selected) ||
                    !getAvailableContextLimits(selected.contextWindow ?? null)
                      .length)
                    ? '；该模型不支持思考强度与上下文窗口设置'
                    : ''}
                </p>
              </>
            )}
            {error ? (
              <p role="alert" className="text-caption text-destructive mt-2">
                {error}
              </p>
            ) : null}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
