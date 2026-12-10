'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import { MarkdownEditor } from '@/components/knowledge-doc/markdown-editor'
import { Button } from '@/components/ui/button'
import { useKnowledgeDocRun } from './use-knowledge-doc-run'

export type KnowledgeDocPanelProps = {
  resourceId: string
  threadId: string
  onClose: () => void
}

const DRAFT_DEBOUNCE_MS = 800

const STAGE_LABEL: Record<string, string> = {
  outline: '大纲',
  document: '正文',
  saved: '已保存',
}

export function KnowledgeDocPanel({
  resourceId,
  threadId,
  onClose,
}: KnowledgeDocPanelProps) {
  const { run, loading, error, stale, start, resume, saveDraft } =
    useKnowledgeDocRun({ resourceId, threadId })

  const [editorState, setEditorState] = useState<{
    key: string
    content: string
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const runId = run?.runId
  const status = run?.status
  const stage = run?.stage
  const draft = run?.draft
  const outline = run?.outline
  const document = run?.document

  const suspendedKey =
    status === 'suspended' && runId ? `${runId}:${stage}` : null
  if (suspendedKey !== null && editorState?.key !== suspendedKey) {
    setEditorState({
      key: suspendedKey,
      content: draft ?? (stage === 'outline' ? outline : document) ?? '',
    })
  }
  const content =
    suspendedKey !== null && editorState?.key === suspendedKey
      ? editorState.content
      : ''

  useEffect(
    () => () => {
      if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
    },
    [],
  )

  const handleEditorChange = useCallback(
    (value: string) => {
      setEditorState(current =>
        current ? { ...current, content: value } : current,
      )
      if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
      draftTimerRef.current = setTimeout(() => {
        void saveDraft(value)
      }, DRAFT_DEBOUNCE_MS)
    },
    [saveDraft],
  )

  const runAction = useCallback(async (action: () => Promise<void>) => {
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
    setBusy(true)
    try {
      await action()
    } finally {
      setBusy(false)
    }
  }, [])

  const handleConfirm = useCallback(() => {
    if (!stage) return
    void runAction(async () => {
      // 先 flush 草稿再 resume：resume 失败时最近编辑仍已落盘。
      if (content) await saveDraft(content)
      await resume(
        stage === 'outline' ? { outline: content } : { document: content },
      )
    })
  }, [stage, content, saveDraft, resume, runAction])

  const handleStart = useCallback(() => {
    void runAction(start)
  }, [start, runAction])

  const disabled = busy || loading

  return (
    <aside className="bg-background flex h-dvh w-[480px] shrink-0 flex-col border-l">
      <header className="flex items-center justify-between border-b px-4 py-3">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold">知识文档</h2>
          {stage ? (
            <span className="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs">
              {STAGE_LABEL[stage] ?? stage}
            </span>
          ) : null}
        </div>
        <Button
          variant="ghost"
          size="sm"
          aria-label="关闭知识文档面板"
          onClick={onClose}
        >
          关闭
        </Button>
      </header>

      {error ? (
        <div
          role="alert"
          className="bg-destructive/10 text-destructive mx-4 mt-3 rounded-md border p-3 text-sm"
        >
          {error}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {loading ? (
          <div aria-busy="true" className="text-muted-foreground text-sm">
            加载中…
          </div>
        ) : !run ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <p className="text-muted-foreground text-sm">
              从当前会话生成一篇知识文档：先产出大纲，确认后生成正文，最后保存为
              Markdown。
            </p>
            <Button onClick={handleStart} disabled={disabled}>
              开始生成
            </Button>
          </div>
        ) : run.status === 'running' ? (
          <div className="flex h-full flex-col items-center justify-center gap-3">
            <p aria-busy="true" className="text-muted-foreground text-sm">
              {run.stage === 'document' ? '正在生成文档…' : '正在生成大纲…'}
            </p>
            {stale ? (
              <>
                <p className="text-destructive text-sm">生成似乎已中断</p>
                <Button
                  variant="outline"
                  onClick={handleStart}
                  disabled={disabled}
                >
                  重试
                </Button>
              </>
            ) : null}
          </div>
        ) : run.status === 'suspended' ? (
          <MarkdownEditor
            key={suspendedKey ?? run.runId}
            defaultValue={content}
            onChange={handleEditorChange}
          />
        ) : run.status === 'success' ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <p className="text-sm font-medium">文档已保存</p>
            <code className="bg-muted max-w-full rounded-md px-3 py-2 text-xs break-all">
              {run.result?.filePath}
            </code>
            <Button variant="outline" onClick={handleStart} disabled={disabled}>
              重新生成
            </Button>
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <p className="text-destructive text-sm">
              {run.error ?? '生成失败'}
            </p>
            <Button variant="outline" onClick={handleStart} disabled={disabled}>
              重试
            </Button>
          </div>
        )}
      </div>

      {run?.status === 'suspended' ? (
        <footer className="border-t p-4">
          <Button
            className="w-full"
            onClick={handleConfirm}
            disabled={disabled}
          >
            {run.stage === 'outline' ? '确认大纲并生成文档' : '保存为 Markdown'}
          </Button>
        </footer>
      ) : null}
    </aside>
  )
}
