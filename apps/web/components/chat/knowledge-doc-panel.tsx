'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import { MarkdownEditor } from '@/components/knowledge-doc/markdown-editor'
import { Button } from '@/components/ui/button'
import type { KnowledgeDocRun } from '@/lib/knowledge-doc-api'
import {
  STEP_LABELS,
  activeStepIndex,
  stageKey,
} from '@/lib/knowledge-doc-steps'
import { useKnowledgeDocContext } from './knowledge-doc-context'

export type KnowledgeDocPanelProps = {
  onClose: () => void
}

const DRAFT_DEBOUNCE_MS = 800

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

export function KnowledgeDocPanel({ onClose }: KnowledgeDocPanelProps) {
  const {
    run,
    loading,
    error,
    stale,
    setEditorContent,
    start,
    confirm,
    saveDraft,
  } = useKnowledgeDocContext()

  const [busy, setBusy] = useState(false)
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const status = run?.status
  const stage = run?.stage
  const key = stageKey(run)

  const initialContent =
    run?.draft ??
    (stage === 'outline' ? run?.outline : run?.document) ??
    ''

  useEffect(
    () => () => {
      if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
    },
    [],
  )

  const handleEditorChange = useCallback(
    (value: string) => {
      setEditorContent(value)
      if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
      draftTimerRef.current = setTimeout(() => {
        void saveDraft(value)
      }, DRAFT_DEBOUNCE_MS)
    },
    [setEditorContent, saveDraft],
  )

  const runAction = useCallback(async (action: () => Promise<void>) => {
    setBusy(true)
    try {
      await action()
    } finally {
      setBusy(false)
    }
  }, [])

  const handleConfirm = useCallback(() => {
    if (!status || status !== 'suspended') return
    void runAction(async () => {
      // 先 flush 草稿再 resume：resume 失败时最近编辑仍已落盘。
      if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
      await confirm()
    })
  }, [status, confirm, runAction])

  const handleStart = useCallback(() => {
    void runAction(start)
  }, [start, runAction])

  const disabled = busy || loading

  return (
    <aside className="bg-background flex h-full min-w-0 flex-col">
      <header className="flex h-12 shrink-0 items-center justify-between border-b px-4">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold">知识文档</h2>
          {run ? (
            <span className="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs">
              {badgeLabel(run)}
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
            key={key ?? run.runId}
            defaultValue={initialContent}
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

      {status === 'suspended' ? (
        <footer className="flex shrink-0 items-center justify-end border-t px-4 py-2">
          <Button size="sm" onClick={handleConfirm} disabled={disabled}>
            {stage === 'outline' ? '确认大纲并生成文档' : '保存为 Markdown'}
          </Button>
        </footer>
      ) : null}
    </aside>
  )
}
