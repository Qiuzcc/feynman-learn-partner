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

import type { KnowledgeDocRun } from '@feynman-learn-partner/contracts'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import { stageKey } from '@/features/knowledge-doc/knowledge-doc-steps'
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
  start: (messageId?: string) => Promise<string | null>
  reload: () => Promise<void>
  confirm: () => Promise<void>
  saveDraft: (content: string) => Promise<void>
  startOrOpen: (clientAnchorMessageId?: string) => Promise<void>
  openPanel: () => void
  clientAnchorMessageId: string | null
  clientAnchorRunId: string | null
}

export const KnowledgeDocContext =
  createContext<KnowledgeDocContextValue | null>(null)

const DRAFT_DEBOUNCE_MS = 800

type KnowledgeDocProviderProps = {
  threadId: string | null
  onOpenPanel: () => void
  children: ReactNode
}

export function KnowledgeDocProvider({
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
    start: createRun,
    reload: reloadRuns,
    resume,
    saveDraft,
  } = useKnowledgeDocRun({ threadId: threadId ?? '' })

  const [editorDraft, setEditorDraft] = useState<{
    key: string
    content: string
  } | null>(null)
  const [clientAnchor, setClientAnchor] = useState<{
    threadId: string
    messageId: string
    runId: string
  } | null>(null)
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const scope = useWorkspaceScope()
  const key = stageKey(run)

  const clearDraftTimer = useCallback(() => {
    if (!draftTimerRef.current) return
    clearTimeout(draftTimerRef.current)
    draftTimerRef.current = null
  }, [])

  // 切换到下一阶段/关闭时丢弃上一阶段的待写草稿。
  useEffect(() => {
    scope.signal.addEventListener('abort', clearDraftTimer, { once: true })
    return () => {
      clearDraftTimer()
      scope.signal.removeEventListener('abort', clearDraftTimer)
    }
  }, [scope, key, clearDraftTimer])

  // 在子组件读取新会话的上下文前丢弃旧锚点，切回时也不再复用。
  if (clientAnchor && clientAnchor.threadId !== threadId) setClientAnchor(null)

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

  const start = useCallback(async (messageId?: string) => {
    const runId = await createRun()
    if (threadId && runId && !scope.signal.aborted) {
      setClientAnchor(messageId ? { threadId, messageId, runId } : null)
    }
    return runId
  }, [createRun, scope, threadId])

  const startOrOpen = useCallback(async (clientAnchorMessageId?: string) => {
    if (!threadId) return
    const latestRuns = await reloadRuns()
    if (scope.signal.aborted) return
    if (latestRuns === null) {
      // 列表刷新失败：保留错误并打开面板，不能盲目启动新 run。
      onOpenPanel()
      return
    }
    const latest = latestRuns[0]
    const active =
      latest !== undefined &&
      (latest.status === 'running' || latest.status === 'suspended')
    if (!active) await start(clientAnchorMessageId)
    if (!scope.signal.aborted) onOpenPanel()
  }, [reloadRuns, start, onOpenPanel, threadId, scope])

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
      startOrOpen,
      openPanel,
      clientAnchorMessageId: clientAnchor?.messageId ?? null,
      clientAnchorRunId: clientAnchor?.runId ?? null,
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
      startOrOpen,
      openPanel,
      clientAnchor,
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
