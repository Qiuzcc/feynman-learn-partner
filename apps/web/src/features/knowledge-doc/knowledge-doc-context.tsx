import type { PublicServiceIssue } from '@feynman-learn-partner/contracts'
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import { useStore } from 'zustand'
import { createEditorStore } from './editor-store'
import type { KnowledgeDocRun } from '@/lib/http/rpc-types'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import { stageKey } from '@/features/knowledge-doc/knowledge-doc-steps'
import { KnowledgeDocCancelDialog } from './knowledge-doc-cancel-dialog'
import { isActiveRun, useKnowledgeDocRun } from './use-knowledge-doc-run'

export type KnowledgeDocContextValue = {
  threadId: string
  runs: KnowledgeDocRun[]
  run: KnowledgeDocRun | null
  loading: boolean
  issue?: PublicServiceIssue
  error: string | null
  stale: boolean
  blocksSend: boolean
  cancelling: boolean
  requestCancel: () => void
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
    issue,
    error,
    stale,
    start: createRun,
    starting,
    cancel,
    cancelling: stopping,
    reload: reloadRuns,
    resume,
    saveDraft,
  } = useKnowledgeDocRun({ threadId: threadId ?? '' })

  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const scope = useWorkspaceScope()
  const key = stageKey(run)

  const [preflight, setPreflight] = useState(false)
  const [dialogKey, setDialogKey] = useState<string | null>(null)
  const [discarding, setDiscarding] = useState(false)
  const cancelling = stopping || discarding
  const blocksSend =
    loading ||
    starting ||
    preflight ||
    cancelling ||
    !!(run && isActiveRun(run))
  const opening = useRef(false)
  const writing = useRef<Promise<void> | null>(null)
  const operation = useRef<'cancel' | 'confirm' | null>(null)
  const identity = useMemo(
    () => ({ threadId, scope, editor: createEditorStore() }),
    [threadId, scope],
  )
  const { editor } = identity
  const editorDraft = useStore(editor, state =>
    state.editorDraft?.key === key ? state.editorDraft : null,
  )
  const clientAnchor = useStore(editor, state => state.clientAnchor)
  const current = useRef<typeof identity | null>(identity)
  const isCurrent = useCallback(
    () => current.current === identity && !scope.signal.aborted,
    [identity, scope],
  )

  const isCurrentStage = useCallback(
    () => isCurrent() && editor.getState().stageKey === key,
    [isCurrent, editor, key],
  )
  useLayoutEffect(() => {
    current.current = identity
    const reset = () => editor.setState(editor.getInitialState(), true)
    scope.signal.addEventListener('abort', reset, { once: true })
    return () => {
      scope.signal.removeEventListener('abort', reset)
      reset()
      current.current = null
      opening.current = false
      writing.current = null
      operation.current = null
    }
  }, [identity, scope, editor])

  const [owner, setOwner] = useState(identity)
  if (owner !== identity) {
    setOwner(identity)
    setPreflight(false)
    setDiscarding(false)
  }
  if (dialogKey && dialogKey !== key) setDialogKey(null)

  const clearDraftTimer = useCallback(() => {
    if (!draftTimerRef.current) return
    clearTimeout(draftTimerRef.current)
    draftTimerRef.current = null
  }, [])

  // 切换到下一阶段/关闭时丢弃上一阶段的待写草稿。
  useLayoutEffect(() => {
    if (!scope.signal.aborted)
      editor.setState({ stageKey: key, editorDraft: null })
    scope.signal.addEventListener('abort', clearDraftTimer, { once: true })
    return () => {
      clearDraftTimer()
      scope.signal.removeEventListener('abort', clearDraftTimer)
    }
  }, [scope, key, editor, clearDraftTimer])

  const queueDraft = useCallback(
    (content: string) => {
      const save = () =>
        isCurrentStage() ? saveDraft(content) : Promise.resolve()
      const pending = writing.current ? writing.current.then(save) : save()
      writing.current = pending
      void pending.finally(() => {
        if (writing.current === pending) writing.current = null
      })
      return pending
    },
    [isCurrentStage, saveDraft],
  )

  const scheduleDraft = useCallback(
    (content: string) => {
      clearDraftTimer()
      if (!content) return
      draftTimerRef.current = setTimeout(() => {
        draftTimerRef.current = null
        void queueDraft(content)
      }, DRAFT_DEBOUNCE_MS)
    },
    [clearDraftTimer, queueDraft],
  )

  const setEditorContent = useCallback(
    (content: string) => {
      if (!key || operation.current || !isCurrentStage()) return
      editor.setState({ editorDraft: { key, content } })
      scheduleDraft(content)
    },
    [key, scheduleDraft, editor, isCurrentStage],
  )

  const discard = useCallback(
    async (consent: boolean) => {
      if (!run || !isActiveRun(run) || operation.current || stopping) return
      operation.current = 'cancel'
      setDiscarding(true)
      setDialogKey(null)
      clearDraftTimer()
      try {
        if (writing.current) await writing.current
        if (!isCurrent()) return
        const result = await cancel(run.runId, consent)
        if (!isCurrent()) return
        if (!result && editorDraft?.key === key)
          scheduleDraft(editorDraft.content)
      } catch {
        // 另一窗口可能已进入下一阶段并保存草稿，按最新阶段确认。
        if (!isCurrent()) return
        const latest = await reloadRuns()
        if (!isCurrent()) return
        const target = latest?.find(item => item.runId === run.runId)
        setDialogKey(target ? stageKey(target) : key)
      } finally {
        if (isCurrent()) {
          operation.current = null
          setDiscarding(false)
        }
      }
    },
    [
      run,
      stopping,
      clearDraftTimer,
      isCurrent,
      cancel,
      reloadRuns,
      editorDraft,
      key,
      scheduleDraft,
    ],
  )

  const requestCancel = useCallback(() => {
    if (!run || operation.current || cancelling) return
    const original = run.stage === 'outline' ? run.outline : run.document
    if (
      key &&
      ((editorDraft?.key === key && editorDraft.content !== original) ||
        (run.draft !== null && run.draft !== original))
    ) {
      setDialogKey(key)
    } else {
      void discard(false)
    }
  }, [run, key, editorDraft, cancelling, discard])

  const reload = useCallback(async () => {
    await reloadRuns()
  }, [reloadRuns])

  const confirm = useCallback(async () => {
    if (!run || !key || operation.current || cancelling) return
    const content =
      editorDraft?.key === key
        ? editorDraft.content
        : (run.draft ?? (run.stage === 'outline' ? run.outline : run.document))
    if (!content) return
    operation.current = 'confirm'
    clearDraftTimer()
    try {
      await queueDraft(content)
      if (isCurrentStage())
        await resume(
          run.stage === 'outline'
            ? { outline: content }
            : { document: content },
        )
    } finally {
      if (isCurrent()) operation.current = null
    }
  }, [
    run,
    key,
    editorDraft,
    queueDraft,
    resume,
    clearDraftTimer,
    isCurrent,
    isCurrentStage,
    cancelling,
  ])

  const openPanel = useCallback(() => {
    onOpenPanel()
  }, [onOpenPanel])

  const start = useCallback(
    async (messageId?: string) => {
      const runId = await createRun()
      if (threadId && runId && isCurrent()) {
        editor.setState({
          clientAnchor: messageId ? { messageId, runId } : null,
        })
      }
      return runId
    },
    [createRun, editor, isCurrent, threadId],
  )

  const startOrOpen = useCallback(
    async (clientAnchorMessageId?: string) => {
      if (!threadId || opening.current || !isCurrent()) return
      opening.current = true
      setPreflight(true)
      try {
        const latestRuns = await reloadRuns()
        if (!isCurrent()) return
        if (latestRuns && !latestRuns.some(isActiveRun))
          await start(clientAnchorMessageId)
        if (isCurrent()) onOpenPanel()
      } finally {
        if (isCurrent()) {
          opening.current = false
          setPreflight(false)
        }
      }
    },
    [reloadRuns, start, onOpenPanel, threadId, isCurrent],
  )

  const value = useMemo<KnowledgeDocContextValue>(
    () => ({
      threadId: threadId ?? '',
      runs,
      run,
      loading,
      issue,
      error,
      stale,
      blocksSend,
      cancelling,
      requestCancel,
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
      issue,
      error,
      stale,
      blocksSend,
      cancelling,
      requestCancel,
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
      {dialogKey && dialogKey === key ? (
        <KnowledgeDocCancelDialog
          onDismiss={() => setDialogKey(null)}
          onConfirm={() => void discard(true)}
        />
      ) : null}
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
