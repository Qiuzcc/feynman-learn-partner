'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import type { KnowledgeDocRun } from '@/lib/knowledge-doc-api'
import { stageKey } from '@/lib/knowledge-doc-steps'
import { useKnowledgeDocRun } from './use-knowledge-doc-run'

export type KnowledgeDocContextValue = {
  threadId: string
  runs: KnowledgeDocRun[]
  run: KnowledgeDocRun | null
  loading: boolean
  error: string | null
  stale: boolean
  editorDraft: { key: string; content: string } | null
  setEditorContent: (content: string) => void
  start: () => Promise<void>
  reload: () => Promise<void>
  confirm: () => Promise<void>
  saveDraft: (content: string) => Promise<void>
  reveal: (runId: string) => Promise<void>
  startOrOpen: () => Promise<void>
  openPanel: () => void
}

export const KnowledgeDocContext =
  createContext<KnowledgeDocContextValue | null>(null)

const DRAFT_DEBOUNCE_MS = 800

type KnowledgeDocProviderProps = {
  resourceId: string
  threadId: string | null
  onOpenPanel: () => void
  children: ReactNode
}

export function KnowledgeDocProvider({
  resourceId,
  threadId,
  onOpenPanel,
  children,
}: KnowledgeDocProviderProps) {
  const {
    run,
    runs,
    loading,
    error,
    stale,
    start,
    reload: reloadRuns,
    resume,
    saveDraft,
    reveal,
  } = useKnowledgeDocRun({ resourceId, threadId: threadId ?? '' })

  const [editorDraft, setEditorDraft] = useState<{
    key: string
    content: string
  } | null>(null)
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const key = stageKey(run)

  const clearDraftTimer = useCallback(() => {
    if (!draftTimerRef.current) return
    clearTimeout(draftTimerRef.current)
    draftTimerRef.current = null
  }, [])

  // 切换到下一阶段/关闭时丢弃上一阶段的待写草稿。
  useEffect(() => clearDraftTimer, [key, clearDraftTimer])

  const setEditorContent = useCallback(
    (content: string) => {
      if (!key) return
      setEditorDraft({ key, content })
      clearDraftTimer()
      draftTimerRef.current = setTimeout(() => {
        draftTimerRef.current = null
        void saveDraft(content)
      }, DRAFT_DEBOUNCE_MS)
    },
    [key, saveDraft, clearDraftTimer],
  )

  const reload = useCallback(async () => {
    await reloadRuns()
  }, [reloadRuns])

  const confirm = useCallback(async () => {
    if (!run || run.status !== 'suspended' || !key) return
    // 卡片与面板共用入口：先取消待写草稿，再由 confirm 统一落盘后 resume。
    clearDraftTimer()
    const content =
      editorDraft?.key === key
        ? editorDraft.content
        : (run.draft ?? (run.stage === 'outline' ? run.outline : run.document))
    if (!content) return

    await saveDraft(content)
    await resume(
      run.stage === 'outline' ? { outline: content } : { document: content },
    )
  }, [run, key, editorDraft, saveDraft, resume, clearDraftTimer])

  const openPanel = useCallback(() => {
    onOpenPanel()
  }, [onOpenPanel])

  const startOrOpen = useCallback(async () => {
    if (!threadId) return
    const latestRuns = await reloadRuns()
    if (latestRuns === null) {
      // 列表刷新失败：保留错误并打开面板，不能盲目启动新 run。
      onOpenPanel()
      return
    }
    const latest = latestRuns[0]
    const active =
      latest !== undefined &&
      (latest.status === 'running' || latest.status === 'suspended')
    if (!active) await start()
    onOpenPanel()
  }, [reloadRuns, start, onOpenPanel, threadId])

  const value = useMemo<KnowledgeDocContextValue>(
    () => ({
      threadId: threadId ?? '',
      runs,
      run,
      loading,
      error,
      stale,
      editorDraft,
      setEditorContent,
      start,
      reload,
      confirm,
      saveDraft,
      reveal,
      startOrOpen,
      openPanel,
    }),
    [
      threadId,
      runs,
      run,
      loading,
      error,
      stale,
      editorDraft,
      setEditorContent,
      start,
      reload,
      confirm,
      saveDraft,
      reveal,
      startOrOpen,
      openPanel,
    ],
  )

  return (
    <KnowledgeDocContext.Provider value={value}>
      {children}
    </KnowledgeDocContext.Provider>
  )
}

export function useKnowledgeDocContext(): KnowledgeDocContextValue {
  const value = useContext(KnowledgeDocContext)
  if (!value) throw new Error('KnowledgeDocProvider is missing')
  return value
}

export function useOptionalKnowledgeDocContext(): KnowledgeDocContextValue | null {
  return useContext(KnowledgeDocContext)
}
