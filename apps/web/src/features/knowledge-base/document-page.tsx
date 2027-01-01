import { reconcileLibrary } from './library-query'
import { usePageReady } from '@/components/workspace/page-ready'
import {
  useCallback,
  useEffectEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { useNavigate } from '@tanstack/react-router'

import { documentLimitMessage } from '@/lib/document-error'
import { downloadMarkdown } from '@/lib/download-markdown'
import { DocumentToolbar } from './document-toolbar'
import { DocumentEditor } from '@/features/knowledge-base/document-editor'
import { useDesktopTrafficLightInset } from '@/components/workspace/use-desktop-traffic-light-inset'
import type { KnowledgeDocumentDetail } from '@/lib/http/rpc-types'
import { knowledgeApi } from '@/features/knowledge-base/api'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import { ConversationApiError } from '@/lib/http/request'

import { useWorkspaceMasked } from '@/components/workspace/workspace-mask'
import type { MarkdownEditorHandle } from '@/components/markdown/markdown-editor'

type LeaveIntent = 'back' | 'cancel'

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
  if (documentLimitMessage(error)) return documentLimitMessage(error)!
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
  const masked = useWorkspaceMasked()
  const editorRef = useRef<MarkdownEditorHandle>(null)
  const [editorReady, setEditorReady] = useState(false)
  const [editorSession, setEditorSession] = useState(0)
  const [draft, setDraftState] = useState('')
  // A shortcut can flush and submit before React commits the new draft.
  const latest = useRef('')
  const setDraft = useCallback((value: string) => {
    latest.current = value
    setDraftState(value)
  }, [])
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const [isEditing, setIsEditing] = useState(false)
  const [metadataPending, setMetadataPending] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [intent, setIntent] = useState<LeaveIntent | null>(null)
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
    const controller = new AbortController()
    const signal = AbortSignal.any([scope.signal, controller.signal])
    const current = () =>
      !signal.aborted && currentRequestKey.current === requestKey

    // visit 会更新最近访问时间，派发前确认本次挂载仍然有效。
    queueMicrotask(() => {
      if (!current()) return
      void knowledgeApi({ ...scope, signal })
        .visitKnowledgeDocument(documentId)
        .then(loaded => {
          if (!current()) return
          // A new document/resource always starts in the safe readonly state.
          setIsEditing(false)
          setSaving(false)
          setMetadataPending(false)
          setIntent(null)
          setDocument(loaded)
          setDraft(loaded.content)
          setError(null)
        })
        .catch(cause => {
          if (!current()) return
          setIsEditing(false)
          setSaving(false)
          setMetadataPending(false)
          setIntent(null)
          setDocument(null)
          setDraft('')
          if (unavailable(cause)) {
            reconcileLibrary(scope, { type: 'delete', id: documentId })
            void navigate({ to: '/knowledge', replace: true })
          } else setError(errorMessage(cause))
        })
        .finally(() => {
          if (current()) setLoadedKey(requestKey)
        })
    })
    return () => controller.abort()
  }, [documentId, requestKey, scope, navigate, setDraft])

  const isCurrent = () =>
    !scope.signal.aborted && currentRequestKey.current === requestKey
  const dirty = document !== null && draft !== document.content

  const handleExport = () => {
    if (!document || !isCurrent() || masked || isEditing) return
    try {
      downloadMarkdown(document)
      setError(null)
    } catch {
      setError('导出失败，请重试')
    }
  }

  const toggleFavorite = async () => {
    if (!document || !isCurrent() || metadataPending || saving || isEditing)
      return
    setMetadataPending(true)
    setError(null)
    try {
      const { favorite, updatedAt } = await knowledgeApi(
        scope,
      ).setKnowledgeDocumentFavorite(document.id, !document.favorite)
      reconcileLibrary(scope, {
        type: 'update',
        id: document.id,
        patch: { favorite, updatedAt },
      })
      if (isCurrent())
        setDocument(current => current && { ...current, favorite, updatedAt })
    } catch (cause) {
      if (!isCurrent()) return
      if (unavailable(cause)) {
        reconcileLibrary(scope, { type: 'delete', id: document.id })
        void navigate({ to: '/knowledge', replace: true })
      } else setError(errorMessage(cause))
    } finally {
      if (isCurrent()) setMetadataPending(false)
    }
  }

  const rename = async (name: string) => {
    if (!document || !isCurrent() || masked || metadataPending || saving) return
    setMetadataPending(true)
    setError(null)
    try {
      const { title, updatedAt } = await knowledgeApi(
        scope,
      ).renameKnowledgeDocument(document.id, name)
      reconcileLibrary(scope, {
        type: 'update',
        id: document.id,
        patch: { title, updatedAt },
      })
      if (isCurrent())
        setDocument(current => current && { ...current, title, updatedAt })
    } catch (cause) {
      if (!isCurrent()) return
      if (unavailable(cause)) {
        reconcileLibrary(scope, { type: 'delete', id: document.id })
        void navigate({ to: '/knowledge', replace: true })
      } else setError('重命名失败，请重试')
    } finally {
      if (isCurrent()) setMetadataPending(false)
    }
  }

  const save = async (returnAfter: boolean) => {
    if (
      !isCurrent() ||
      !document ||
      !isEditing ||
      !editorReady ||
      saving ||
      metadataPending
    )
      return
    editorRef.current?.flush()
    const content = latest.current
    if (content === document.content) return
    const id = document.id
    setSaving(true)
    setError(null)
    try {
      const updated = await knowledgeApi(scope).updateKnowledgeDocument(
        id,
        content,
      )
      reconcileLibrary(scope, {
        type: 'update',
        id,
        patch: { updatedAt: updated.updatedAt },
      })
      if (!isCurrent()) return
      setDocument(updated)
      setDraft(updated.content)
      setIsEditing(false)
      setIntent(null)
      if (returnAfter) navigate({ to: '/knowledge' })
    } catch (cause) {
      if (!isCurrent()) return
      if (unavailable(cause)) {
        reconcileLibrary(scope, { type: 'delete', id: document.id })
        void navigate({ to: '/knowledge', replace: true })
      } else setError(errorMessage(cause))
    } finally {
      if (isCurrent()) setSaving(false)
    }
  }

  const requestLeave = (action: LeaveIntent) => {
    if (saving || !document) return
    if (isEditing) editorRef.current?.flush()
    if (isEditing && latest.current !== document.content) {
      setIntent(action)
    } else if (action === 'back') {
      void navigate({ to: '/knowledge' })
    } else {
      setIsEditing(false)
      setError(null)
    }
  }

  const discard = () => {
    if (!document || saving) return
    setIntent(null)
    if (intent === 'back') {
      void navigate({ to: '/knowledge' })
      return
    }
    setDraft(document.content)
    setError(null)
    setIsEditing(false)
    // Only an explicit discard drops the abandoned undo stack.
    setEditorSession(n => n + 1)
  }

  const shortcut = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.target instanceof HTMLInputElement ||
      event.isComposing ||
      event.altKey ||
      event.shiftKey ||
      !(event.metaKey || event.ctrlKey) ||
      event.key.toLowerCase() !== 's' ||
      window.document.querySelector(
        'dialog[open], [role="dialog"], [role="alertdialog"]',
      )
    )
      return
    event.preventDefault()
    if (!event.repeat) void save(false)
  })
  useEffect(() => {
    if (!isEditing || intent || masked || loadedKey !== requestKey) return
    const handler = (event: KeyboardEvent) => shortcut(event)
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [isEditing, intent, masked, loadedKey, requestKey])

  const loaded = loadedKey === requestKey
  const currentDocument = loaded ? document : null
  usePageReady(!!currentDocument && editorReady)

  const navigation = { sidebarCollapsed, onToggleSidebar, reserveTrafficLights }
  return (
    <main className="@container flex h-full min-w-0 flex-col">
      {!currentDocument && (
        <DocumentToolbar
          navigation={navigation}
          onBack={() => void navigate({ to: '/knowledge' })}
        />
      )}
      {!loaded ? (
        <p role="status" className="text-muted-foreground p-4 text-meta">
          正在加载文档
        </p>
      ) : currentDocument ? (
        <DocumentEditor
          key={requestKey}
          navigation={navigation}
          metadataPending={metadataPending}
          onToggleFavorite={toggleFavorite}
          onRename={rename}
          document={currentDocument}
          draft={draft}
          isEditing={isEditing}
          dirty={dirty}
          saving={saving}
          error={error}
          editorReady={editorReady}
          onReadyChange={setEditorReady}
          editorRef={editorRef}
          editorSession={editorSession}
          confirmOpen={intent !== null}
          cancelling={intent === 'cancel'}
          onCancel={() => requestLeave('cancel')}
          onExport={handleExport}
          onEdit={() => {
            setError(null)
            setIsEditing(true)
          }}
          onChange={setDraft}
          onUpdate={() => void save(false)}
          onBack={() => requestLeave('back')}
          onContinueEditing={() => setIntent(null)}
          onDiscard={discard}
          onConfirmSave={() => void save(intent === 'back')}
        />
      ) : error ? (
        <div
          role="alert"
          className="bg-destructive/10 text-destructive m-4 rounded-md border p-3 text-meta"
        >
          <p>{error}</p>
        </div>
      ) : null}
    </main>
  )
}
