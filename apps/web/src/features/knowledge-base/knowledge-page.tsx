import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { useNavigate } from '@tanstack/react-router'

import { PageHeader } from '@/components/workspace/page-header'
import { PanelToggle } from '@/components/workspace/panel-toggle'
import { ConfirmDialog } from '@/features/knowledge-base/confirm-dialog'
import { DocumentList } from '@/features/knowledge-base/document-list'
import { useDesktopTrafficLightInset } from '@/components/workspace/use-desktop-traffic-light-inset'
import type {
  KnowledgeDocumentListOptions,
  KnowledgeDocumentSummary,
} from '@feynman-learn-partner/contracts'
import {
  deleteKnowledgeDocument,
  listKnowledgeDocuments,
  setKnowledgeDocumentFavorite,
} from '@/features/knowledge-base/api'
import { useConversations } from '@/features/chat/conversations-provider'

export type KnowledgePageProps = {
  sidebarCollapsed: boolean
  onToggleSidebar: () => void
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function KnowledgePage({
  sidebarCollapsed,
  onToggleSidebar,
}: KnowledgePageProps) {
  const reserveTrafficLights = useDesktopTrafficLightInset(sidebarCollapsed)
  const { resourceId } = useConversations()
  const navigate = useNavigate()
  const [tab, setTab] = useState<KnowledgeDocumentListOptions['tab']>('recent')
  const [sort, setSort] =
    useState<KnowledgeDocumentListOptions['sort']>('recent')
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [documents, setDocuments] = useState<KnowledgeDocumentSummary[]>([])
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const requestKey = JSON.stringify([resourceId, tab, debouncedQuery, sort])
  const loading = loadedKey !== requestKey
  const [error, setError] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] =
    useState<KnowledgeDocumentSummary | null>(null)
  const [reloadVersion, setReloadVersion] = useState(0)
  const currentRequestKey = useRef(requestKey)
  const [pendingDocumentIds, setPendingDocumentIds] = useState<Set<string>>(
    () => new Set(),
  )
  const pendingRef = useRef(new Set<string>())

  useLayoutEffect(() => {
    currentRequestKey.current = requestKey
  }, [requestKey])

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 250)
    return () => clearTimeout(timer)
  }, [query])

  useEffect(() => {
    if (!resourceId) return
    let active = true

    void listKnowledgeDocuments(resourceId, {
      tab,
      query: debouncedQuery,
      sort,
    })
      .then(result => {
        if (!active) return
        setDocuments(result)
        setError(null)
      })
      .catch(cause => {
        if (!active) return
        setError(errorMessage(cause))
      })
      .finally(() => {
        if (active) setLoadedKey(requestKey)
      })

    return () => {
      active = false
    }
  }, [debouncedQuery, reloadVersion, requestKey, resourceId, sort, tab])

  const beginMutation = useCallback((id: string) => {
    if (pendingRef.current.has(id)) return false
    pendingRef.current.add(id)
    setPendingDocumentIds(new Set(pendingRef.current))
    return true
  }, [])

  const finishMutation = useCallback((id: string) => {
    pendingRef.current.delete(id)
    setPendingDocumentIds(new Set(pendingRef.current))
  }, [])

  const handleToggleFavorite = useCallback(
    (document: KnowledgeDocumentSummary) => {
      if (!resourceId || !beginMutation(document.id)) return
      void setKnowledgeDocumentFavorite(
        resourceId,
        document.id,
        !document.favorite,
      )
        .then(updated => {
          if (currentRequestKey.current !== requestKey) return
          setDocuments(current =>
            tab === 'favorites' && !updated.favorite
              ? current.filter(item => item.id !== updated.id)
              : current.map(item => (item.id === updated.id ? updated : item)),
          )
          setError(null)
          // A list started before this mutation may still be in flight. Reload
          // to make the server's post-mutation state authoritative.
          setReloadVersion(version => version + 1)
        })
        .catch(cause => {
          if (currentRequestKey.current === requestKey)
            setError(errorMessage(cause))
        })
        .finally(() => finishMutation(document.id))
    },
    [beginMutation, finishMutation, requestKey, resourceId, tab],
  )

  const handleDelete = useCallback(() => {
    if (!resourceId || !deleteTarget) return
    const id = deleteTarget.id
    if (!beginMutation(id)) return
    setDeleteTarget(null)
    void deleteKnowledgeDocument(resourceId, id)
      .then(() => {
        if (currentRequestKey.current !== requestKey) return
        setDocuments(current => current.filter(item => item.id !== id))
        setError(null)
        setReloadVersion(version => version + 1)
      })
      .catch(cause => {
        if (currentRequestKey.current === requestKey)
          setError(errorMessage(cause))
      })
      .finally(() => finishMutation(id))
  }, [beginMutation, deleteTarget, finishMutation, requestKey, resourceId])

  return (
    <div className="flex h-full min-w-0 flex-col">
      <PageHeader
        title="知识库"
        subtitle=""
        reserveTrafficLights={reserveTrafficLights}
        leading={
          <PanelToggle
            side="left"
            collapsed={sidebarCollapsed}
            onToggle={onToggleSidebar}
          />
        }
      />
      <main className="min-h-0 flex-1">
        <DocumentList
          documents={documents}
          tab={tab}
          query={query}
          sort={sort}
          loading={loading}
          error={error}
          onTabChange={setTab}
          onQueryChange={setQuery}
          onSortChange={setSort}
          onToggleFavorite={handleToggleFavorite}
          onDelete={setDeleteTarget}
          pendingDocumentIds={pendingDocumentIds}
          onOpen={document =>
            navigate({
              to: '/knowledge/$documentId',
              params: { documentId: document.id },
            })
          }
        />
      </main>
      <ConfirmDialog
        open={deleteTarget !== null}
        title="删除文档？"
        description={`确定删除“${deleteTarget?.title ?? ''}”吗？此操作无法撤销。`}
        confirmLabel="确认删除"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
