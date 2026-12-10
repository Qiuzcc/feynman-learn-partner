'use client'

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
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
  startOrOpen: () => Promise<void>
  openPanel: () => void
}

export const KnowledgeDocContext =
  createContext<KnowledgeDocContextValue | null>(null)

type KnowledgeDocProviderProps = {
  resourceId: string
  threadId: string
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
  } = useKnowledgeDocRun({ resourceId, threadId })

  const [editorDraft, setEditorDraft] = useState<{
    key: string
    content: string
  } | null>(null)

  const key = stageKey(run)

  const setEditorContent = useCallback(
    (content: string) => {
      if (!key) return
      setEditorDraft({ key, content })
    },
    [key],
  )

  const reload = useCallback(async () => {
    await reloadRuns()
  }, [reloadRuns])

  const confirm = useCallback(async () => {
    if (!run || run.status !== 'suspended' || !key) return
    const content =
      editorDraft?.key === key
        ? editorDraft.content
        : run.stage === 'outline'
          ? run.outline
          : run.document
    if (!content) return

    await saveDraft(content)
    await resume(
      run.stage === 'outline' ? { outline: content } : { document: content },
    )
  }, [run, key, editorDraft, saveDraft, resume])

  const openPanel = useCallback(() => {
    onOpenPanel()
  }, [onOpenPanel])

  const startOrOpen = useCallback(async () => {
    const latestRuns = await reloadRuns()
    const latest = latestRuns[0]
    const active =
      latest !== undefined &&
      (latest.status === 'running' || latest.status === 'suspended')
    if (!active) await start()
    onOpenPanel()
  }, [reloadRuns, start, onOpenPanel])

  const value = useMemo<KnowledgeDocContextValue>(
    () => ({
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
