import { ServiceFeedback } from '@/features/auth/service-feedback'
import {
  BoxIcon,
  CheckIcon,
  FileTextIcon,
  RotateCwIcon,
  TriangleAlertIcon,
} from 'lucide-react'

import { Link } from '@tanstack/react-router'

import type { ReasoningLevel } from '@feynman-learn-partner/contracts'
import type {
  KnowledgeDocGenerationModel,
  KnowledgeDocRun,
} from '@/lib/http/rpc-types'
import { reasoningLabels } from '@/lib/reasoning-labels'
import {
  countCharacters,
  documentTitle,
  formatCount,
} from '@/features/knowledge-doc/knowledge-doc-preview'
import {
  resolvedSteps,
  currentStepId,
  activeStatus,
  activeStepIndex,
  stageKey,
} from '@/features/knowledge-doc/knowledge-doc-steps'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useOptionalKnowledgeDocContext } from './knowledge-doc-context'

import { Stepper } from './knowledge-doc-stepper'

export type KnowledgeDocExchangeProps = {
  run: KnowledgeDocRun
  latest: boolean
  stale?: boolean
  editorDraft: { key: string; content: string } | null
  onCancel: () => void
  cancelling: boolean
  onOpenPanel: () => void
  onConfirm: () => Promise<void>
  onRetry: () => Promise<void>
}

function describeRun(run: KnowledgeDocRun, content: string): string {
  const stepId = currentStepId(run)
  switch (stepId) {
    case 'extract-history':
      return '正在整理本会话的内容…'
    case 'generate-outline': {
      const { messageCount } = run.stats
      return messageCount === null
        ? '正在生成大纲…'
        : `正在基于 ${messageCount} 条消息生成大纲…`
    }
    case 'review-outline':
      return '大纲已生成，请在右侧面板中查看和编辑大纲。确认后将继续生成正文。'
    case 'generate-document':
      return '正在按确认后的大纲生成正文…'
    case 'review-document':
      return `正文已生成，共 ${formatCount(countCharacters(content))} 字。确认后保存到知识库。`
    case 'save-document':
      return '正在保存到知识库…'
  }
}

function pillState(
  run: KnowledgeDocRun,
  stale: boolean,
): { label: string; kind: 'primary' | 'danger' | 'muted' } {
  if (stale) return { label: '疑似中断', kind: 'danger' }
  if (run.status === 'failed') return { label: '失败', kind: 'danger' }
  if (run.status === 'success') return { label: '已保存', kind: 'primary' }
  if (activeStatus(run) === 'waiting_user') {
    return { label: '等待你确认', kind: 'primary' }
  }
  return { label: '进行中', kind: 'muted' }
}

const PILL_CLASS: Record<'primary' | 'danger' | 'muted', string> = {
  primary: 'bg-primary-soft text-primary',
  danger: 'bg-destructive/10 text-destructive',
  muted: 'bg-muted text-muted-foreground',
}

const reasoningBars: Record<ReasoningLevel, number> = {
  none: 0,
  low: 1,
  medium: 2,
  high: 3,
  xhigh: 4,
  max: 4,
}

function GenerationModelInfo({
  model,
}: {
  model: KnowledgeDocGenerationModel
}) {
  const { name, reasoningLevel } = model
  const bars = reasoningLevel ? reasoningBars[reasoningLevel] : 0
  const levelLabel =
    reasoningLevel === undefined
      ? '未指定'
      : reasoningLevel === null
        ? '不支持调节'
        : reasoningLabels[reasoningLevel]
  return (
    <div className="bg-muted/60 dark:bg-muted mt-2 rounded-lg px-3 py-2.5">
      <dl className="flex flex-col gap-1.5 text-meta @min-[501px]:flex-row @min-[501px]:items-center @min-[501px]:gap-4">
        <div className="flex min-w-0 items-start gap-2.5 @min-[501px]:items-center">
          <dt className="text-primary flex w-[94px] shrink-0 items-center gap-1.5 font-medium whitespace-nowrap @min-[501px]:w-auto">
            <BoxIcon className="size-4" aria-hidden />
            使用中模型
          </dt>
          <dd className="min-w-0 font-semibold wrap-anywhere">{name}</dd>
        </div>
        <div className="flex shrink-0 items-center gap-2.5 @min-[501px]:before:mr-1.5 @min-[501px]:before:h-3.5 @min-[501px]:before:w-px @min-[501px]:before:bg-muted-foreground/30">
          <dt className="text-muted-foreground flex w-[94px] items-center gap-1.5 @min-[501px]:w-auto">
            <span
              aria-hidden
              className="flex w-4 items-end justify-center gap-0.5"
            >
              {['h-1', 'h-[7px]', 'h-2.5', 'h-[13px]'].map((height, index) => (
                <span
                  key={height}
                  className={cn(
                    'w-0.5 rounded-full',
                    height,
                    index < bars ? 'bg-primary' : 'bg-muted-foreground/30',
                  )}
                />
              ))}
            </span>
            思考强度
          </dt>
          <dd className="font-semibold">{levelLabel}</dd>
        </div>
      </dl>
      <p className="text-muted-foreground mt-1 text-caption">
        可在「设置 → 工作流」中调整，
        <span className="inline-block">仅对新任务生效。</span>
      </p>
    </div>
  )
}

export function KnowledgeDocExchange({
  run,
  latest,
  stale = false,
  editorDraft,
  onOpenPanel,
  onCancel,
  cancelling,
  onConfirm,
  onRetry,
}: KnowledgeDocExchangeProps) {
  if (run.status === 'cancelled' || run.status === 'cancelling' || cancelling) {
    return (
      <div
        data-slot="knowledge-doc-exchange"
        role="status"
        className="text-muted-foreground flex items-center gap-2 rounded-xl border p-3.5 text-meta"
      >
        <FileTextIcon className="size-4" aria-hidden />
        知识文档 · {run.status === 'cancelled' ? '已放弃' : '正在放弃…'}
      </div>
    )
  }
  const steps = resolvedSteps(run)
  const active = activeStepIndex({ ...run, steps })
  const step = steps[active]
  const model =
    step?.id === 'generate-outline'
      ? run.generationModels?.outline
      : step?.id === 'generate-document'
        ? run.generationModels?.document
        : undefined
  const editedContent =
    editorDraft && editorDraft.key === stageKey(run)
      ? editorDraft.content
      : null
  const content =
    editedContent ??
    run.draft ??
    (run.stage === 'outline' ? run.outline : run.document) ??
    ''
  const pill = pillState(run, stale)
  const review = !latest || run.status === 'success'

  return (
    <div
      data-slot="knowledge-doc-exchange"
      className="bg-card text-card-foreground fade-in slide-in-from-bottom-1 @container animate-in rounded-xl border p-3.5 duration-150"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={cn(
            'grid size-6 shrink-0 place-items-center rounded-md',
            run.status === 'failed'
              ? 'bg-destructive/10 text-destructive'
              : 'bg-primary-soft text-primary',
          )}
        >
          {run.status === 'success' ? (
            <CheckIcon className="size-4" aria-hidden />
          ) : run.status === 'failed' ? (
            <TriangleAlertIcon className="size-4" aria-hidden />
          ) : (
            <FileTextIcon className="size-4" aria-hidden />
          )}
        </span>
        <div className="flex flex-1 flex-wrap items-center gap-x-3">
          <span className="text-body font-semibold">知识文档</span>
          <span className="text-muted-foreground text-meta whitespace-nowrap tabular-nums">
            步骤 {run.status === 'success' ? 6 : active + 1} / 6
          </span>
        </div>
        <span
          data-testid="kd-pill"
          className={cn(
            'ml-auto inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-meta font-medium whitespace-nowrap',
            PILL_CLASS[pill.kind],
          )}
        >
          {pill.kind === 'muted' ? (
            <span className="size-1 animate-pulse rounded-full bg-current" />
          ) : null}
          {pill.label}
        </span>
      </div>

      <Stepper run={run} />

      {run.status === 'success' ? (
        <>
          <p className="mt-2.5 text-body font-medium wrap-anywhere">
            《{run.title ?? documentTitle(content) ?? '知识文档'}》
          </p>
          {run.result ? (
            <Link
              to="/knowledge/$documentId"
              params={{ documentId: run.result.documentId }}
              className="text-primary hover:text-primary-hover mt-2.5 inline-block text-meta font-medium underline underline-offset-2"
            >
              在知识库中打开
            </Link>
          ) : null}
        </>
      ) : (
        <p
          className={cn(
            'text-muted-foreground mt-2.5 text-meta wrap-anywhere',
            (run.status === 'failed' || stale) && 'text-destructive',
          )}
        >
          {stale
            ? '已经一段时间没有新的进展，生成可能已中断。'
            : run.status === 'failed'
              ? (run.error ?? '生成失败')
              : describeRun(run, content)}
        </p>
      )}

      {!stale &&
      run.status === 'running' &&
      step.status === 'running' &&
      model ? (
        <GenerationModelInfo model={model} />
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        {latest && (run.status === 'running' || run.status === 'suspended') ? (
          <Button
            type="button"
            variant="destructive"
            className="mr-auto border-destructive/30"
            onClick={onCancel}
          >
            放弃生成
          </Button>
        ) : null}
        {review ? (
          <Button type="button" variant="ghost" onClick={onOpenPanel}>
            打开面板
          </Button>
        ) : stale ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => void onRetry()}
          >
            刷新状态
          </Button>
        ) : run.status === 'failed' ? (
          <Button type="button" onClick={() => void onRetry()}>
            <RotateCwIcon className="size-4" aria-hidden />
            重试
          </Button>
        ) : run.status === 'suspended' ? (
          <>
            <Button type="button" variant="ghost" onClick={onOpenPanel}>
              {run.stage === 'outline' ? '打开大纲' : '打开正文'}
            </Button>
            <Button type="button" onClick={() => void onConfirm()}>
              {run.stage === 'outline' ? '确认并继续' : '保存到知识库'}
            </Button>
          </>
        ) : (
          <Button type="button" variant="ghost" onClick={onOpenPanel}>
            查看进度
          </Button>
        )}
      </div>
    </div>
  )
}

export function KnowledgeDocCommandBubble() {
  return (
    <div className="flex justify-end">
      <div className="bg-muted flex items-center gap-1.5 rounded-2xl px-3.5 py-2 text-body">
        <span className="text-muted-foreground text-body" aria-hidden>
          /
        </span>
        <span>生成知识文档</span>
        <span className="text-muted-foreground rounded border px-1 text-caption">
          命令
        </span>
      </div>
    </div>
  )
}

export function selectAnchoredRuns(
  runs: KnowledgeDocRun[],
  messageId: string | null,
  clientAnchorMessageId: string | null = null,
  clientAnchorRunId: string | null = null,
  legacyUserId?: string | null,
): KnowledgeDocRun[] {
  return runs
    .filter(run => run.hasAnchor === true)
    .filter(run => {
      const anchor =
        run.runId === clientAnchorRunId && clientAnchorMessageId !== null
          ? clientAnchorMessageId
          : run.anchorMessageId
      return (
        anchor === messageId ||
        (legacyUserId != null && anchor === legacyUserId)
      )
    })
    .slice()
    .reverse()
}

export function KnowledgeDocExchangeSlot({
  messageId,
  legacyUserId,
  preferClientAnchor = true,
}: {
  messageId: string | null
  legacyUserId?: string | null
  preferClientAnchor?: boolean
}) {
  const knowledgeDoc = useOptionalKnowledgeDocContext()
  if (!knowledgeDoc) return null

  const anchored = selectAnchoredRuns(
    knowledgeDoc.runs,
    messageId,
    preferClientAnchor ? knowledgeDoc.clientAnchorMessageId : null,
    knowledgeDoc.clientAnchorRunId,
    legacyUserId,
  )
  if (anchored.length === 0) return null

  const latestId = knowledgeDoc.run?.runId

  return (
    <div className={cn('space-y-6 px-2 pt-2', messageId === null && 'pb-4')}>
      {anchored.map(run => {
        const latest = run.runId === latestId
        return (
          <div key={run.runId} className="flex flex-col gap-2">
            <KnowledgeDocCommandBubble />
            {latest && knowledgeDoc.issue && (
              <ServiceFeedback issue={knowledgeDoc.issue} />
            )}
            {latest && knowledgeDoc.error ? (
              <p role="alert" className="text-destructive text-meta">
                {knowledgeDoc.error}
              </p>
            ) : null}
            <KnowledgeDocExchange
              run={run}
              latest={latest}
              stale={latest && knowledgeDoc.stale}
              editorDraft={knowledgeDoc.editorDraft}
              onOpenPanel={knowledgeDoc.openPanel}
              onCancel={knowledgeDoc.requestCancel}
              cancelling={latest && knowledgeDoc.cancelling}
              onConfirm={knowledgeDoc.confirm}
              onRetry={async () => {
                if (knowledgeDoc.stale) await knowledgeDoc.reload()
                else await knowledgeDoc.start(messageId ?? undefined)
              }}
            />
          </div>
        )
      })}
    </div>
  )
}
