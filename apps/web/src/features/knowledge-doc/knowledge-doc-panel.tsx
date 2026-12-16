import { Link } from '@tanstack/react-router'

import { MarkdownEditor } from '@/components/markdown/markdown-editor'
import type { KnowledgeDocRun } from '@feynman-learn-partner/contracts'
import {
  STEP_LABELS,
  activeStepIndex,
  stageKey,
} from '@/features/knowledge-doc/knowledge-doc-steps'
import { useKnowledgeDocContext } from './knowledge-doc-context'

function badgeLabel(run: KnowledgeDocRun | null): string | null {
  if (!run) return null
  if (run.status === 'running') {
    const step = run.steps[activeStepIndex(run)]
    if (step) return `${STEP_LABELS[step.id]}中`
    return run.stage === 'document' ? '生成正文中' : '生成大纲中'
  }
  if (run.status === 'suspended') {
    return run.stage === 'document' ? '等待确认正文' : '等待确认大纲'
  }
  if (run.status === 'success') return '已保存'
  return '失败'
}

export function KnowledgeDocPanel() {
  const { run, loading, error, stale, editorDraft, setEditorContent } =
    useKnowledgeDocContext()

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
    <aside className="bg-background flex h-full min-w-0 flex-col">
      <header className="flex h-[60px] shrink-0 items-center border-b px-4">
        <div className="flex items-center gap-2">
          <h2 className="text-title font-semibold">知识文档</h2>
          {run ? (
            <span className="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-caption">
              {badgeLabel(run)}
            </span>
          ) : null}
        </div>
      </header>

      {error ? (
        <div
          role="alert"
          className="bg-destructive/10 text-destructive mx-4 mt-3 rounded-md border p-3 text-meta"
        >
          {error}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {loading ? (
          <div aria-busy="true" className="text-muted-foreground text-meta">
            加载中…
          </div>
        ) : !run ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <p className="text-muted-foreground text-meta">
              从当前会话生成一篇知识文档：在对话输入框输入
              <span className="text-foreground font-mono"> / </span>
              生成知识文档，再用对话区的卡片完成确认与保存。
            </p>
          </div>
        ) : run.status === 'running' ? (
          <div className="flex h-full flex-col items-center justify-center gap-3">
            <p aria-busy="true" className="text-muted-foreground text-meta">
              {run.stage === 'document' ? '正在生成文档…' : '正在生成大纲…'}
            </p>
            {stale ? (
              <p className="text-destructive text-meta">
                生成似乎已中断，可在对话区的卡片中重试。
              </p>
            ) : null}
          </div>
        ) : run.status === 'suspended' ? (
          <>
            <MarkdownEditor
              key={key ?? run.runId}
              defaultValue={initialContent}
              onChange={setEditorContent}
            />
            <p className="text-muted-foreground mt-3 text-caption">
              编辑会自动保存为草稿；在对话区的卡片中确认后继续。
            </p>
          </>
        ) : run.status === 'success' ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <p className="text-body font-medium">文档已保存</p>
            {run.result ? (
              <Link
                to="/knowledge/$documentId"
                params={{ documentId: run.result.documentId }}
                className="bg-foreground text-background inline-flex h-8 items-center rounded-md px-3 text-body font-medium hover:opacity-90"
              >
                在知识库中打开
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
      </div>

      {status === 'suspended' ? (
        <footer className="text-muted-foreground shrink-0 border-t px-4 py-2 text-caption">
          确认与保存操作在对话区的卡片上完成。
        </footer>
      ) : null}
    </aside>
  )
}
