import { useState } from 'react'
import { useOptionalWorkspaceScope } from '@/components/workspace/workspace-scope'
import { downloadMarkdown } from '@/lib/download-markdown'
import { ServiceFeedback } from '@/features/auth/service-feedback'
import { ArrowUpRight, CircleCheck, FileText, X } from 'lucide-react'
import { Link } from '@tanstack/react-router'

import { Button } from '@/components/ui/button'
import { ScrollViewport } from '@/components/ui/scroll-viewport'
import { AsyncMarkdownEditor } from '@/components/markdown/async-markdown-editor'
import { KNOWLEDGE_DOC_COMMAND } from '@/lib/slash-commands'
import { cn } from '@/lib/utils'
import type { KnowledgeDocRun } from '@/lib/http/rpc-types'
import {
  STEP_LABELS,
  currentStepId,
  stageKey,
} from '@/features/knowledge-doc/knowledge-doc-steps'
import { useKnowledgeDocContext } from './knowledge-doc-context'

function badgeLabel(run: KnowledgeDocRun | null): string | null {
  if (!run) return null
  if (run.status === 'running') {
    return `${STEP_LABELS[currentStepId(run)]}中`
  }
  if (run.status === 'suspended') {
    return run.stage === 'document' ? '等待确认正文' : '等待确认大纲'
  }
  if (run.status === 'cancelled') return '已放弃'
  if (run.status === 'cancelling') return '正在放弃…'
  if (run.status === 'success') return '已保存'
  return '失败'
}

export function KnowledgeDocPanel({ onClose }: { onClose?: () => void }) {
  const {
    run,
    loading,
    issue,
    error,
    stale,
    editorDraft,
    setEditorContent,
    cancelling,
    reload,
  } = useKnowledgeDocContext()

  const scope = useOptionalWorkspaceScope()
  const [downloadError, setDownloadError] = useState<string>()
  const status = run?.status
  const stage = run?.stage
  const key = stageKey(run)

  const initialContent =
    editorDraft && editorDraft.key === key
      ? editorDraft.content
      : (run?.draft ??
        (stage === 'outline' ? run?.outline : run?.document) ??
        '')

  return (
    <aside className="bg-background @container flex h-full min-w-0 flex-col">
      <header className="flex h-[60px] shrink-0 items-center gap-2.5 border-b px-[18px] @max-[381px]:gap-2 @max-[381px]:px-3">
        <span className="inline-grid size-7 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
          <FileText className="size-4" aria-hidden="true" />
        </span>
        <h2 className="shrink-0 text-title font-semibold">知识文档</h2>
        {run && (
          <span
            role="status"
            className={cn(
              'inline-flex min-w-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-caption font-medium',
              status === 'suspended' || status === 'success'
                ? 'bg-teal-50 text-teal-800 dark:bg-teal-900/40 dark:text-teal-200'
                : status === 'failed'
                  ? 'bg-destructive/10 text-destructive'
                  : status === 'running'
                    ? 'bg-primary-soft text-primary'
                    : 'bg-muted text-muted-foreground',
            )}
          >
            <span
              className="size-1.5 shrink-0 rounded-full bg-current"
              aria-hidden="true"
            />
            <span className="truncate">{badgeLabel(run)}</span>
          </span>
        )}
        {scope?.kind === 'anonymous' &&
          run?.document &&
          (stage === 'document' || status === 'success') && (
            <Button
              size="sm"
              variant="outline"
              aria-label="导出 Markdown"
              onClick={() => {
                if (scope.signal.aborted || !run.document) return
                if (status !== 'success' && initialContent !== run.document) {
                  setDownloadError('编辑内容尚未保存，请先保存或复制。')
                  return
                }
                try {
                  downloadMarkdown({
                    title: run.document.match(/^# +(.+)/m)?.[1] ?? '知识文档',
                    content: run.document,
                  })
                  setDownloadError(undefined)
                } catch {
                  setDownloadError('导出失败，请重试')
                }
              }}
            >
              导出
            </Button>
          )}
        {onClose && (
          <button
            type="button"
            aria-label="收起面板"
            title="收起面板"
            className="text-muted-foreground hover:bg-muted hover:text-foreground ml-auto inline-grid size-8 shrink-0 place-items-center rounded-lg"
            onClick={onClose}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        )}
      </header>

      {downloadError && <p role="alert">{downloadError}</p>}
      {issue && <ServiceFeedback issue={issue} />}
      {error ? (
        <div
          role="alert"
          className="bg-destructive/10 text-destructive mx-4 mt-3 rounded-md border p-3 text-meta"
        >
          {error}
          <Button type="button" variant="ghost" onClick={() => void reload()}>
            刷新状态
          </Button>
        </div>
      ) : null}

      <ScrollViewport
        key={key}
        className={cn(
          'min-h-0 flex-1',
          status === 'suspended'
            ? [
                'pt-2 pb-14 [--editor-gutter:16px] @min-[480px]:[--editor-gutter:32px]',
                // 只隐藏块操作按钮，保留 BlockEdit 提供的斜杠菜单。
                '[&_.milkdown-block-handle]:hidden!',
              ]
            : 'p-4',
        )}
      >
        {loading ? (
          <div aria-busy="true" className="text-muted-foreground text-meta">
            加载中…
          </div>
        ) : !run ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <p className="text-muted-foreground text-meta">
              在对话输入框输入{' '}
              <code className="text-primary bg-primary-soft rounded-md px-1.5 py-0.5 whitespace-nowrap">
                /{KNOWLEDGE_DOC_COMMAND.label}
              </code>
              ，再用对话区的卡片完成确认与保存。
            </p>
          </div>
        ) : run.status === 'cancelled' || run.status === 'cancelling' ? (
          <p className="text-muted-foreground text-meta" role="status">
            {run.status === 'cancelled'
              ? '已放弃本次生成，可以继续对话。'
              : '正在放弃…'}
          </p>
        ) : run.status === 'running' ? (
          <div className="flex h-full flex-col items-center justify-center gap-3">
            <p aria-busy="true" className="text-muted-foreground text-meta">
              正在{STEP_LABELS[currentStepId(run)]}…
            </p>
            {stale ? (
              <p className="text-destructive text-meta">
                生成似乎已中断。
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => void reload()}
                >
                  刷新状态
                </Button>
              </p>
            ) : null}
          </div>
        ) : run.status === 'suspended' ? (
          <AsyncMarkdownEditor
            density="compact"
            defaultValue={initialContent}
            onChange={setEditorContent}
            scrollable={false}
            flushOnBlur
            hideToolbar
            readOnly={cancelling}
          />
        ) : run.status === 'success' ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <CircleCheck
              className="size-11 text-teal-700 dark:text-teal-300"
              aria-hidden="true"
            />
            <p className="text-title font-semibold">文档已保存</p>
            {run.result ? (
              <Link
                to="/knowledge/$documentId"
                params={{ documentId: run.result.documentId }}
                className="bg-primary text-primary-foreground hover:bg-primary-hover inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-meta font-medium"
              >
                在知识库中打开{' '}
                <ArrowUpRight className="size-4" aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <p className="text-destructive text-meta">
              {run.error ?? '生成失败'}
            </p>
            <p className="text-muted-foreground text-caption">
              可以在对话区的卡片中重试。
            </p>
          </div>
        )}
      </ScrollViewport>
    </aside>
  )
}
