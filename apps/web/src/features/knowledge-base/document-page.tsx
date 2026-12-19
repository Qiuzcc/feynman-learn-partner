import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'

import { PageHeader } from '@/components/workspace/page-header'
import { PanelToggle } from '@/components/workspace/panel-toggle'
import { DocumentEditor } from '@/features/knowledge-base/document-editor'
import { useDesktopTrafficLightInset } from '@/components/workspace/use-desktop-traffic-light-inset'
import type { KnowledgeDocumentDetail } from '@feynman-learn-partner/contracts'
import { knowledgeApi } from '@/features/knowledge-base/api'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import { ConversationApiError } from '@/lib/http/request'

function unavailable(cause: unknown) {
  return (
    cause instanceof ConversationApiError && [403, 404].includes(cause.status)
  )
}

export type DocumentPageProps = {
  documentId: string
  sidebarCollapsed: boolean
  onToggleSidebar: () => void
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function DocumentPage({
  documentId,
  sidebarCollapsed,
  onToggleSidebar,
}: DocumentPageProps) {
  const navigate = useNavigate()
  const reserveTrafficLights = useDesktopTrafficLightInset(sidebarCollapsed)
  const scope = useWorkspaceScope()
  const [document, setDocument] = useState<KnowledgeDocumentDetail | null>(null)
  const [draft, setDraft] = useState('')
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const [isEditing, setIsEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const requestKey = JSON.stringify([
    scope.origin,
    scope.userId,
    scope.epoch,
    documentId,
  ])
  const currentRequestKey = useRef<string | null>(null)

  useLayoutEffect(() => {
    currentRequestKey.current = requestKey
    return () => {
      currentRequestKey.current = null
    }
  }, [requestKey])

  useEffect(() => {
    if (scope.signal.aborted || !documentId) return
    let active = true

    void knowledgeApi(scope)
      .visitKnowledgeDocument(documentId)
      .then(loaded => {
        if (!active || scope.signal.aborted) return
        // A new document/resource always starts in the safe readonly state.
        setIsEditing(false)
        setSaving(false)
        setConfirmOpen(false)
        setDocument(loaded)
        setDraft(loaded.content)
        setError(null)
      })
      .catch(cause => {
        if (!active || scope.signal.aborted) return
        setIsEditing(false)
        setSaving(false)
        setConfirmOpen(false)
        setDocument(null)
        setDraft('')
        if (unavailable(cause))
          void navigate({ to: '/knowledge', replace: true })
        else setError(errorMessage(cause))
      })
      .finally(() => {
        if (active && !scope.signal.aborted) setLoadedKey(requestKey)
      })

    return () => {
      active = false
    }
  }, [documentId, requestKey, scope, navigate])

  const isCurrent = () =>
    !scope.signal.aborted && currentRequestKey.current === requestKey
  const dirty = document !== null && draft !== document.content

  const save = async (returnAfter: boolean) => {
    if (scope.signal.aborted || !document || !dirty || saving) return
    const id = document.id
    const content = draft
    setSaving(true)
    setError(null)
    try {
      const updated = await knowledgeApi(scope).updateKnowledgeDocument(
        id,
        content,
      )
      if (!isCurrent()) return
      setDocument(updated)
      setDraft(updated.content)
      setIsEditing(false)
      setConfirmOpen(false)
      if (returnAfter) navigate({ to: '/knowledge' })
    } catch (cause) {
      if (!isCurrent()) return
      if (unavailable(cause)) void navigate({ to: '/knowledge', replace: true })
      else setError(errorMessage(cause))
    } finally {
      if (isCurrent()) setSaving(false)
    }
  }

  const back = () => {
    if (saving) return
    if (isEditing && dirty) setConfirmOpen(true)
    else navigate({ to: '/knowledge' })
  }

  const loaded = loadedKey === requestKey
  const currentDocument = loaded ? document : null

  return (
    <div className="flex h-full min-w-0 flex-col">
      <PageHeader
        title={currentDocument?.title ?? '知识库'}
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
        {!loaded ? (
          <p role="status" className="text-muted-foreground p-4 text-meta">
            正在加载文档
          </p>
        ) : currentDocument ? (
          <DocumentEditor
            document={currentDocument}
            draft={draft}
            isEditing={isEditing}
            dirty={dirty}
            saving={saving}
            error={error}
            confirmOpen={confirmOpen}
            onEdit={() => setIsEditing(true)}
            onChange={setDraft}
            onUpdate={() => void save(false)}
            onBack={back}
            onContinueEditing={() => setConfirmOpen(false)}
            onDiscard={() => {
              setConfirmOpen(false)
              navigate({ to: '/knowledge' })
            }}
            onSaveAndReturn={() => void save(true)}
          />
        ) : error ? (
          <div
            role="alert"
            className="bg-destructive/10 text-destructive m-4 rounded-md border p-3 text-meta"
          >
            <p>{error}</p>
            <button
              type="button"
              className="mt-3 rounded-md border px-3 py-1.5 text-body"
              onClick={() => navigate({ to: '/knowledge' })}
            >
              返回
            </button>
          </div>
        ) : null}
      </main>
    </div>
  )
}
