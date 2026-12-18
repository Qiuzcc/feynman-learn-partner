import {
  CheckIcon,
  FileTextIcon,
  RotateCwIcon,
  TriangleAlertIcon,
} from 'lucide-react'

import { Link } from '@tanstack/react-router'

import type { KnowledgeDocRun } from '@feynman-learn-partner/contracts'
import {
  countCharacters,
  documentPreview,
  formatCount,
  outlineSections,
} from '@/features/knowledge-doc/knowledge-doc-preview'
import {
  resolvedSteps,
  currentStepId,
  activeStatus,
  activeStepIndex,
  stageKey,
} from '@/features/knowledge-doc/knowledge-doc-steps'
import { cn } from '@/lib/utils'
import { useOptionalKnowledgeDocContext } from './knowledge-doc-context'

import { Stepper } from './knowledge-doc-stepper'
import {
  OutlinePreview,
  DocumentPreviewBlock,
} from './knowledge-doc-preview-block'

export type KnowledgeDocExchangeProps = {
  run: KnowledgeDocRun
  latest: boolean
  stale?: boolean
  editorDraft: { key: string; content: string } | null
  onOpenPanel: () => void
  onConfirm: () => Promise<void>
  onRetry: () => Promise<void>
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
      return clause ? `正在基于 ${clause}生成大纲…` : '正在生成大纲…'
    }
    case 'review-outline':
      return `大纲已生成，共 ${outlineSections(content).length} 个章节。确认后继续生成正文。`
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
  primary: 'border-foreground bg-foreground text-background',
  danger: 'border-destructive/40 bg-destructive/10 text-destructive',
  muted: 'border-border bg-muted text-muted-foreground',
}

const GHOST_BUTTON =
  'text-muted-foreground hover:bg-accent hover:text-foreground inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-meta'
const PRIMARY_BUTTON =
  'bg-foreground text-background inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-body font-medium hover:opacity-90'

export function KnowledgeDocExchange({
  run,
  latest,
  stale = false,
  editorDraft,
  onOpenPanel,
  onConfirm,
  onRetry,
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
        <span className="text-title font-semibold">知识文档</span>
        <span className="text-border">·</span>
        <span className="text-muted-foreground font-mono text-caption tabular-nums">
          步骤 {run.status === 'success' ? 6 : active + 1} / 6
        </span>
        <span
          data-testid="kd-pill"
          className={cn(
            'ml-auto inline-flex items-center gap-1 rounded-full border px-2 py-1 text-caption leading-none whitespace-nowrap',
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
          <p className="mt-2.5 text-body font-medium">
            《{run.title ?? documentPreview(content).title ?? '知识文档'}》
          </p>
          <p className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-1.5 text-meta">
            <span>{formatCount(countCharacters(content))} 字</span>
            <span className="text-border">·</span>
            <span>{run.stats.sourceCount} 个引用来源</span>
            <span className="text-border">·</span>
            <span>6 / 6 步完成</span>
          </p>
          {run.result ? (
            <Link
              to="/knowledge/$documentId"
              params={{ documentId: run.result.documentId }}
              className="text-foreground mt-2.5 inline-block text-meta font-medium underline underline-offset-2"
            >
              在知识库中打开
            </Link>
          ) : null}
        </>
      ) : (
        <>
          <p
            className={cn(
              'text-muted-foreground mt-2.5 text-body leading-relaxed',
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
              {run.stage === 'outline' ? '确认并继续' : '保存到知识库'}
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
      <div className="bg-muted flex items-center gap-1.5 rounded-2xl px-3.5 py-2 text-body">
        <span
          className="text-muted-foreground font-mono text-caption"
          aria-hidden
        >
          /
        </span>
        <span>生成知识文档</span>
        {/* eslint-disable-next-line better-tailwindcss/no-restricted-classes -- 高密度命令徽标保留 10px */}
        <span className="text-muted-foreground rounded border px-1 py-0.5 text-2xs leading-none">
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
              onRetry={async () => {
                await knowledgeDoc.start(messageId ?? undefined)
              }}
            />
          </div>
        )
      })}
    </div>
  )
}
