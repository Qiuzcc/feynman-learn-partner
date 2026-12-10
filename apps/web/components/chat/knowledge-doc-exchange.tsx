'use client'

import {
  CheckIcon,
  FileTextIcon,
  FolderOpenIcon,
  RotateCwIcon,
  TriangleAlertIcon,
} from 'lucide-react'
import { useState } from 'react'

import type {
  KnowledgeDocRun,
  KnowledgeDocStep,
  KnowledgeDocStepStatus,
} from '@/lib/knowledge-doc-api'
import {
  countCharacters,
  documentPreview,
  formatCount,
  outlineSections,
} from '@/lib/knowledge-doc-preview'
import {
  STEP_LABELS,
  activeStepIndex,
  stageKey,
} from '@/lib/knowledge-doc-steps'
import { cn } from '@/lib/utils'
import { useOptionalKnowledgeDocContext } from './knowledge-doc-context'

export type KnowledgeDocExchangeProps = {
  run: KnowledgeDocRun
  latest: boolean
  stale?: boolean
  editorDraft: { key: string; content: string } | null
  onOpenPanel: () => void
  onConfirm: () => Promise<void>
  onRetry: () => Promise<void>
  onReveal: () => void
}

const STEP_IDS: KnowledgeDocStep['id'][] = [
  'extract-history',
  'generate-outline',
  'review-outline',
  'generate-document',
  'review-document',
  'save-document',
]

function fallbackSteps(run: KnowledgeDocRun): KnowledgeDocStep[] {
  const done = (count: number): KnowledgeDocStep[] =>
    STEP_IDS.map((id, index) => ({
      id,
      status: index < count ? 'done' : 'pending',
    }))

  if (run.status === 'success') {
    return STEP_IDS.map(id => ({ id, status: 'done' }))
  }
  if (run.status === 'failed') {
    return STEP_IDS.map((id, index) => ({
      id,
      status: index === 0 ? 'failed' : 'pending',
    }))
  }
  if (run.status === 'suspended') {
    const steps = done(run.stage === 'document' ? 4 : 2)
    steps[run.stage === 'document' ? 4 : 2] = {
      id: STEP_IDS[run.stage === 'document' ? 4 : 2],
      status: 'waiting_user',
    }
    return steps
  }
  const running = done(run.stage === 'document' ? 3 : 1)
  running[run.stage === 'document' ? 3 : 1] = {
    id: STEP_IDS[run.stage === 'document' ? 3 : 1],
    status: 'running',
  }
  return running
}

function resolvedSteps(run: KnowledgeDocRun): KnowledgeDocStep[] {
  return run.steps.length > 0 ? run.steps : fallbackSteps(run)
}

function activeStatus(run: KnowledgeDocRun): KnowledgeDocStepStatus {
  const steps = resolvedSteps(run)
  return steps[activeStepIndex({ ...run, steps })]?.status ?? 'pending'
}

function currentStepId(run: KnowledgeDocRun): KnowledgeDocStep['id'] {
  const steps = resolvedSteps(run)
  return steps[activeStepIndex({ ...run, steps })]?.id ?? 'extract-history'
}

function statsClause(run: KnowledgeDocRun): string {
  const parts: string[] = []
  if (run.stats.messageCount !== null) {
    parts.push(`${run.stats.messageCount} 条消息`)
  }
  if (run.stats.sourceCount > 0) {
    parts.push(`${run.stats.sourceCount} 个引用来源`)
  }
  return parts.join('、')
}

function describeRun(run: KnowledgeDocRun, content: string): string {
  const stepId = currentStepId(run)
  switch (stepId) {
    case 'extract-history':
      return '正在整理本会话的内容…'
    case 'generate-outline': {
      const clause = statsClause(run)
      return clause
        ? `正在基于 ${clause}生成大纲…`
        : '正在生成大纲…'
    }
    case 'review-outline':
      return `大纲已生成，共 ${outlineSections(content).length} 个章节。确认后继续生成正文。`
    case 'generate-document':
      return '正在按确认后的大纲生成正文…'
    case 'review-document':
      return `正文已生成，共 ${formatCount(countCharacters(content))} 字。确认后保存为 Markdown。`
    case 'save-document':
      return '正在写入本地文件…'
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
  primary: 'border-foreground bg-foreground text-background',
  danger:
    'border-destructive/40 bg-destructive/10 text-destructive',
  muted: 'border-border bg-muted text-muted-foreground',
}

function StepDot({ status }: { status: KnowledgeDocStepStatus }) {
  if (status === 'done') {
    return <CheckIcon className="size-2.5" aria-hidden />
  }
  if (status === 'running') {
    return (
      <span
        className="border-foreground size-2.5 animate-spin rounded-full border border-t-transparent"
        aria-hidden
      />
    )
  }
  if (status === 'waiting_user') {
    return (
      <span
        className="bg-foreground size-1.5 animate-pulse rounded-full"
        aria-hidden
      />
    )
  }
  if (status === 'failed') {
    return (
      <TriangleAlertIcon className="text-destructive size-2.5" aria-hidden />
    )
  }
  return null
}

function Stepper({ run }: { run: KnowledgeDocRun }) {
  const steps = resolvedSteps(run)
  const active = activeStepIndex({ ...run, steps })

  return (
    <div className="mt-3 grid grid-cols-6" aria-hidden={false}>
      {steps.map((step, index) => (
        <div
          key={step.id}
          data-testid="kd-step"
          data-status={step.status}
          className="relative flex flex-col items-center gap-1.5"
        >
          {index < steps.length - 1 ? (
            <span
              aria-hidden
              className={cn(
                'bg-border absolute top-[8.5px] left-1/2 h-px w-full',
                step.status === 'done' && 'bg-foreground/40',
              )}
            />
          ) : null}
          <span
            className={cn(
              'bg-background relative z-1 grid size-[18px] place-items-center rounded-full border text-[10px]',
              step.status === 'done' &&
                'border-foreground bg-foreground text-background',
              step.status === 'failed' && 'border-destructive text-destructive',
              (step.status === 'running' ||
                step.status === 'waiting_user') &&
                'border-foreground',
              step.status === 'pending' && 'border-border',
            )}
          >
            <StepDot status={step.status} />
          </span>
          <span
            className={cn(
              'text-muted-foreground text-[10px] leading-tight whitespace-nowrap',
              index === active && 'text-foreground font-semibold',
            )}
          >
            {STEP_LABELS[step.id]}
          </span>
        </div>
      ))}
    </div>
  )
}

function OutlinePreview({
  content,
}: {
  content: string
}) {
  const sections = outlineSections(content)
  const [expanded, setExpanded] = useState(false)
  const canExpand = sections.length > 3
  const shown = expanded ? sections : sections.slice(0, 3)

  return (
    <div className="mt-2.5">
      <div
        className={cn(
          'bg-muted/40 relative rounded-lg border px-3 py-2',
          canExpand && !expanded && 'max-h-24 overflow-hidden',
        )}
      >
        <div className="text-muted-foreground mb-1.5 text-[10px] tracking-wide">
          交付预览 · 大纲
        </div>
        <ol className="list-decimal pl-4 text-xs leading-relaxed">
          {shown.map(section => (
            <li key={section}>{section}</li>
          ))}
        </ol>
        {canExpand && !expanded ? (
          <div
            aria-hidden
            className="from-background/90 pointer-events-none absolute inset-x-px bottom-px h-7 rounded-b-lg bg-gradient-to-b to-transparent"
          />
        ) : null}
      </div>
      {canExpand ? (
        <button
          type="button"
          className="text-muted-foreground hover:text-foreground mt-1.5 text-[11px] underline underline-offset-2"
          onClick={() => setExpanded(value => !value)}
        >
          {expanded ? '收起预览' : '展开预览'}
        </button>
      ) : null}
    </div>
  )
}

function DocumentPreviewBlock({ content }: { content: string }) {
  const preview = documentPreview(content)
  const [expanded, setExpanded] = useState(false)
  const canExpand = preview.excerpt.length > 80

  return (
    <div className="mt-2.5">
      <div
        className={cn(
          'bg-muted/40 relative rounded-lg border px-3 py-2',
          canExpand && !expanded && 'max-h-24 overflow-hidden',
        )}
      >
        <div className="text-muted-foreground mb-1.5 text-[10px] tracking-wide">
          交付预览 · 正文
        </div>
        <p className="text-xs font-medium">{preview.title}</p>
        <p
          className={cn(
            'text-muted-foreground mt-0.5 text-xs leading-relaxed',
            !expanded && 'line-clamp-2',
          )}
        >
          {preview.excerpt}
        </p>
        {canExpand && !expanded ? (
          <div
            aria-hidden
            className="from-background/90 pointer-events-none absolute inset-x-px bottom-px h-7 rounded-b-lg bg-gradient-to-b to-transparent"
          />
        ) : null}
      </div>
      {canExpand ? (
        <button
          type="button"
          className="text-muted-foreground hover:text-foreground mt-1.5 text-[11px] underline underline-offset-2"
          onClick={() => setExpanded(value => !value)}
        >
          {expanded ? '收起预览' : '展开预览'}
        </button>
      ) : null}
    </div>
  )
}

function PathChip({
  path,
  onReveal,
}: {
  path: string
  onReveal: () => void
}) {
  const [copied, setCopied] = useState(false)

  return (
    <div className="bg-muted/40 mt-2.5 flex items-center gap-2 rounded-lg border px-2.5 py-1.5">
      <button
        type="button"
        aria-label="打开所在文件夹"
        className="group flex min-w-0 flex-1 items-center gap-1.5 text-left"
        onClick={onReveal}
      >
        <FolderOpenIcon
          className="text-muted-foreground size-3 shrink-0"
          aria-hidden
        />
        <code className="text-muted-foreground min-w-0 truncate font-mono text-[11px] group-hover:text-foreground group-hover:underline">
          {path}
        </code>
      </button>
      <button
        type="button"
        className="text-foreground shrink-0 text-[11px]"
        onClick={() => {
          void navigator.clipboard?.writeText(path)
          setCopied(true)
          setTimeout(() => setCopied(false), 1400)
        }}
      >
        {copied ? '已复制' : '复制路径'}
      </button>
    </div>
  )
}

const GHOST_BUTTON =
  'text-muted-foreground hover:bg-accent hover:text-foreground inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs'
const PRIMARY_BUTTON =
  'bg-foreground text-background inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium hover:opacity-90'

export function KnowledgeDocExchange({
  run,
  latest,
  stale = false,
  editorDraft,
  onOpenPanel,
  onConfirm,
  onRetry,
  onReveal,
}: KnowledgeDocExchangeProps) {
  const steps = resolvedSteps(run)
  const active = activeStepIndex({ ...run, steps })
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
      className="bg-background fade-in slide-in-from-bottom-1 animate-in rounded-xl border p-3.5 duration-150"
    >
      <div className="flex items-center gap-2">
        <span
          className={cn(
            'grid size-[22px] shrink-0 place-items-center rounded-md border',
            run.status === 'success'
              ? 'border-foreground bg-foreground text-background'
              : 'bg-muted',
            run.status === 'failed' && 'border-destructive/40 text-destructive',
          )}
        >
          {run.status === 'success' ? (
            <CheckIcon className="size-3" aria-hidden />
          ) : run.status === 'failed' ? (
            <TriangleAlertIcon className="size-3" aria-hidden />
          ) : (
            <FileTextIcon className="size-3" aria-hidden />
          )}
        </span>
        <span className="text-[13px] font-semibold">知识文档</span>
        <span className="text-border">·</span>
        <span className="text-muted-foreground font-mono text-[11px] tabular-nums">
          步骤 {run.status === 'success' ? 6 : active + 1} / 6
        </span>
        <span
          data-testid="kd-pill"
          className={cn(
            'ml-auto inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[11px] leading-none whitespace-nowrap',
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
          <p className="mt-2.5 text-[13px] font-medium">
            《{run.title ?? documentPreview(content).title ?? '知识文档'}》
          </p>
          <p className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-1.5 text-xs">
            <span>{formatCount(countCharacters(content))} 字</span>
            <span className="text-border">·</span>
            <span>{run.stats.sourceCount} 个引用来源</span>
            <span className="text-border">·</span>
            <span>6 / 6 步完成</span>
          </p>
          {run.result?.filePath ? (
            <PathChip path={run.result.filePath} onReveal={onReveal} />
          ) : null}
        </>
      ) : (
        <>
          <p
            className={cn(
              'text-muted-foreground mt-2.5 text-[13px] leading-relaxed',
              (run.status === 'failed' || stale) && 'text-destructive',
            )}
          >
            {stale
              ? '已经一段时间没有新的进展，生成可能已中断。'
              : run.status === 'failed'
                ? (run.error ?? '生成失败')
                : describeRun(run, content)}
          </p>
          {activeStatus(run) === 'waiting_user' && content ? (
            currentStepId(run) === 'review-outline' ? (
              <OutlinePreview content={content} />
            ) : (
              <DocumentPreviewBlock content={content} />
            )
          ) : null}
        </>
      )}

      <div className="mt-3 flex items-center justify-end gap-1.5">
        {review ? (
          <button type="button" className={GHOST_BUTTON} onClick={onOpenPanel}>
            打开面板
          </button>
        ) : run.status === 'failed' || stale ? (
          <button
            type="button"
            className={PRIMARY_BUTTON}
            onClick={() => void onRetry()}
          >
            <RotateCwIcon className="size-3" aria-hidden />
            重试
          </button>
        ) : run.status === 'suspended' ? (
          <>
            <button
              type="button"
              className={GHOST_BUTTON}
              onClick={onOpenPanel}
            >
              {run.stage === 'outline' ? '打开大纲' : '打开正文'}
            </button>
            <button
              type="button"
              className={PRIMARY_BUTTON}
              onClick={() => void onConfirm()}
            >
              {run.stage === 'outline' ? '确认并继续' : '保存为 Markdown'}
            </button>
          </>
        ) : (
          <button type="button" className={GHOST_BUTTON} onClick={onOpenPanel}>
            查看进度
          </button>
        )}
      </div>
    </div>
  )
}

export function KnowledgeDocCommandBubble() {
  return (
    <div className="flex justify-end">
      <div className="bg-muted flex items-center gap-1.5 rounded-2xl px-3.5 py-2 text-sm">
        <span className="text-muted-foreground font-mono text-xs" aria-hidden>
          /
        </span>
        <span>生成知识文档</span>
        <span className="text-muted-foreground rounded border px-1 py-0.5 text-[10px] leading-none">
          命令
        </span>
      </div>
    </div>
  )
}

export function selectAnchoredRuns(
  runs: KnowledgeDocRun[],
  messageId: string | null,
): KnowledgeDocRun[] {
  return runs
    .filter(run => run.hasAnchor === true)
    .filter(run => run.anchorMessageId === messageId)
    .slice()
    .reverse()
}

export function KnowledgeDocExchangeSlot({
  messageId,
}: {
  messageId: string | null
}) {
  const knowledgeDoc = useOptionalKnowledgeDocContext()
  if (!knowledgeDoc) return null

  const anchored = selectAnchoredRuns(knowledgeDoc.runs, messageId)
  if (anchored.length === 0) return null

  const latestId = knowledgeDoc.runs[0]?.runId

  return (
    <div className={cn('px-2 pt-2', messageId === null && 'pb-4')}>
      {anchored.map(run => {
        const latest = run.runId === latestId
        return (
          <div key={run.runId} className="flex flex-col gap-2">
            <KnowledgeDocCommandBubble />
            <KnowledgeDocExchange
              run={run}
              latest={latest}
              stale={latest && knowledgeDoc.stale}
              editorDraft={knowledgeDoc.editorDraft}
              onOpenPanel={knowledgeDoc.openPanel}
              onConfirm={knowledgeDoc.confirm}
              onRetry={knowledgeDoc.start}
              onReveal={() => void knowledgeDoc.reveal(run.runId)}
            />
          </div>
        )
      })}
    </div>
  )
}
