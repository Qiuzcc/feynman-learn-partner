import {
  useDocumentMutations,
  acquireDocument,
  releaseDocument,
} from './use-document-mutations'
import { confirmMetadata, forgetDocument } from './document-metadata'
import { useQuery } from '@tanstack/react-query'
import {
  libraryOptions,
  reconcileLibrary,
  useLibraryTotal,
} from './library-query'
import { documentLimitMessage } from '@/lib/document-error'
import { ConversationApiError } from '@/lib/http/request'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { usePageReady } from '@/components/workspace/page-ready'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { useNavigate } from '@tanstack/react-router'

import { Upload, X } from 'lucide-react'
import type { Scope } from '@/lib/workspace'
import { ReadingMascot } from '@/components/mascots/reading-mascot'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/workspace/page-header'
import { PanelToggle } from '@/components/workspace/panel-toggle'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { DocumentList } from '@/features/knowledge-base/document-list'
import { useDesktopTrafficLightInset } from '@/components/workspace/use-desktop-traffic-light-inset'
import type {
  KnowledgeDocumentListOptions,
  KnowledgeDocumentSummary,
} from '@/lib/http/rpc-types'
import { knowledgeApi } from '@/features/knowledge-base/api'
import { loadSamples, MarkdownFileError, readMarkdown } from './import-markdown'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'

export type KnowledgePageProps = {
  fromRetelling?: boolean
  onReturn?: () => void
  sidebarCollapsed: boolean
  onToggleSidebar: () => void
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

type ImportResult = {
  succeeded: number
  failures: { index: number; fileName: string; message: string }[]
  skipped: number
}

async function importFiles(
  scope: Scope,
  files: File[],
  onProgress: (current: number) => void,
): Promise<ImportResult | undefined> {
  const api = knowledgeApi(scope)
  const result: ImportResult = { succeeded: 0, failures: [], skipped: 0 }
  for (const [index, file] of files.entries()) {
    if (scope.signal.aborted) return
    onProgress(index + 1)
    try {
      const input = await readMarkdown(file)
      if (scope.signal.aborted) return
      await api.importMarkdown(input)
      result.succeeded++
    } catch (cause) {
      if (scope.signal.aborted) return
      const message =
        cause instanceof MarkdownFileError
          ? cause.message
          : (documentLimitMessage(cause) ?? '导入失败，请重试')
      result.failures.push({ index, fileName: file.name, message })
      if (
        cause instanceof ConversationApiError &&
        cause.code === 'guest_library_full'
      ) {
        result.skipped = files.length - index - 1
        break
      }
    }
  }
  return result
}

export function KnowledgePage({
  fromRetelling,
  onReturn,
  sidebarCollapsed,
  onToggleSidebar,
}: KnowledgePageProps) {
  const reserveTrafficLights = useDesktopTrafficLightInset(sidebarCollapsed)
  const scope = useWorkspaceScope()
  const writes = useDocumentMutations(scope)
  const navigate = useNavigate()
  const [tab, setTab] = useState<KnowledgeDocumentListOptions['tab']>('recent')
  const [sort, setSort] =
    useState<KnowledgeDocumentListOptions['sort']>('recent')
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const options = libraryOptions(scope, { tab, query: debouncedQuery, sort })
  const requestKey = JSON.stringify([
    scope.origin,
    scope.userId,
    scope.epoch,
    ...options.queryKey,
  ])
  const list = useQuery(options)
  const total = useLibraryTotal()
  const debouncing = query !== debouncedQuery
  const rows = debouncing ? [] : (list.data?.documents ?? [])
  const documents = rows
    .map(row => {
      const favorite = writes.favoriteTarget(row.id)
      return favorite === undefined ? row : { ...row, favorite }
    })
    .filter(
      row => tab !== 'favorites' || writes.favoriteTarget(row.id) !== false,
    )
  const loading = debouncing || list.isPending
  usePageReady(!loading && !!list.data)
  const [error, setError] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] =
    useState<KnowledgeDocumentSummary | null>(null)
  const currentRequestKey = useRef(requestKey)
  const [pendingDocumentIds, setPendingDocumentIds] = useState<Set<string>>(
    () => new Set(),
  )
  const pendingRef = useRef(new Set<string>())
  const fileInput = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<{
    current: number
    total: number
  } | null>(null)
  const importing = progress !== null
  const [importResult, setImportResult] = useState<ImportResult | null>(null)
  const importPending = useRef<AbortController | null>(null)
  useLayoutEffect(() => () => importPending.current?.abort(), [scope.signal])

  const [selecting, setSelecting] = useState(
    !!fromRetelling && scope.kind === 'anonymous',
  )
  const [samples, setSamples] = useState<
    Awaited<ReturnType<typeof loadSamples>>
  >([])
  useEffect(() => {
    if (!selecting) return
    let live = true
    void loadSamples()
      .then(items => {
        if (live) setSamples(items)
      })
      .catch(() => {
        if (live) {
          setSelecting(false)
          setError('示例加载失败，请重试')
        }
      })
    return () => {
      live = false
    }
  }, [selecting])
  function closeSamples() {
    if (importPending.current) return
    setSelecting(false)
    onReturn?.()
  }
  async function handleImport(files: File[]) {
    if (!files.length || scope.signal.aborted || importPending.current) return
    const controller = new AbortController()
    importPending.current = controller
    const signal = AbortSignal.any([scope.signal, controller.signal])
    setImportResult(null)
    setError(null)
    try {
      const result = await importFiles({ ...scope, signal }, files, current =>
        setProgress({ current, total: files.length }),
      )
      if (!result || signal.aborted) return
      if (files.length > 1) setImportResult(result)
      else if (result.failures[0]) setError(result.failures[0].message)
      if (!result.succeeded) return
      reconcileLibrary(scope, { type: 'import' })
      setSelecting(false)
      if (onReturn && !result.failures.length) {
        onReturn()
        return
      }
    } finally {
      importPending.current = null
      if (!signal.aborted) setProgress(null)
    }
  }

  useLayoutEffect(() => {
    currentRequestKey.current = requestKey
  }, [requestKey])

  useEffect(() => {
    if (query === debouncedQuery) return
    const timer = setTimeout(() => {
      setDebouncedQuery(query)
    }, 250)
    return () => clearTimeout(timer)
  }, [query, debouncedQuery])

  const beginMutation = useCallback(
    (id: string) => {
      if (!acquireDocument(scope, id)) return false
      pendingRef.current.add(id)
      setPendingDocumentIds(new Set(pendingRef.current))
      return true
    },
    [scope],
  )

  const finishMutation = useCallback(
    (id: string) => {
      releaseDocument(scope, id)
      pendingRef.current.delete(id)
      setPendingDocumentIds(new Set(pendingRef.current))
    },
    [scope],
  )

  async function handleToggleFavorite(document: KnowledgeDocumentSummary) {
    if (scope.signal.aborted || writes.isPending(document.id)) return
    setError(null)
    try {
      await writes.favorite(document.id, !document.favorite)
    } catch (cause) {
      if (!scope.signal.aborted && currentRequestKey.current === requestKey)
        setError(errorMessage(cause))
    }
  }

  async function handleRename(id: string, title: string) {
    if (scope.signal.aborted || !beginMutation(id)) return
    setError(null)
    try {
      const updated = await knowledgeApi(scope).renameKnowledgeDocument(
        id,
        title,
      )
      if (scope.signal.aborted) return
      confirmMetadata(scope, id, {
        title: updated.title,
        updatedAt: updated.updatedAt,
      })
    } catch {
      if (!scope.signal.aborted && currentRequestKey.current === requestKey)
        setError('重命名失败，请重试')
    } finally {
      finishMutation(id)
    }
  }

  const handleDelete = useCallback(() => {
    if (scope.signal.aborted || !deleteTarget) return
    const id = deleteTarget.id
    if (!beginMutation(id)) return
    setDeleteTarget(null)
    void knowledgeApi(scope)
      .deleteKnowledgeDocument(id)
      .then(() => {
        if (scope.signal.aborted) return
        forgetDocument(scope, id)
        if (currentRequestKey.current === requestKey) setError(null)
      })
      .catch(cause => {
        if (!scope.signal.aborted && currentRequestKey.current === requestKey)
          setError(errorMessage(cause))
      })
      .finally(() => finishMutation(id))
  }, [beginMutation, deleteTarget, finishMutation, requestKey, scope])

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
      <main className="@container min-h-0 min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[1192px] px-9 pt-8 pb-16 @max-[761px]:px-[18px] @max-[761px]:pt-6 @max-[381px]:px-3">
          <section className="relative mb-7 flex min-h-[148px] flex-col items-start justify-center gap-[18px] overflow-hidden rounded-2xl border border-blue-100 bg-[radial-gradient(ellipse_at_88%_28%,#dcf7f7,transparent_58%),linear-gradient(115deg,#f3f7ff,#e7f0ff)] px-7 py-6 dark:border-border dark:bg-[radial-gradient(ellipse_at_88%_28%,#184749,transparent_58%),linear-gradient(115deg,#202633,#222c43)] @max-[761px]:min-h-[132px] @max-[761px]:px-[18px] @max-[761px]:py-4">
            <div className="flex max-w-[70%] flex-wrap items-baseline gap-x-3">
              <h1 className="library-heading text-page font-bold tracking-tight">
                我的文档
              </h1>
              {total !== undefined && (
                <span className="text-meta text-muted-foreground">
                  <span aria-hidden="true">· </span>
                  <data aria-label="文档总数" value={total}>
                    {total} 篇
                  </data>
                </span>
              )}
            </div>
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              aria-label="选择 Markdown 文件"
              accept=".md,.markdown"
              disabled={importing}
              onChange={event => {
                const files = Array.from(event.currentTarget.files ?? [])
                event.currentTarget.value = ''
                void handleImport(files)
              }}
            />
            <Button
              type="button"
              className="min-h-10 gap-2 rounded-[10px] px-4 text-meta font-semibold"
              disabled={importing}
              onClick={() => fileInput.current?.click()}
            >
              <Upload aria-hidden="true" />
              <span aria-live="polite">
                {progress
                  ? progress.total > 1
                    ? `正在导入 ${progress.current}/${progress.total}`
                    : '正在导入…'
                  : '导入 Markdown'}
              </span>
            </Button>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 right-[7%] w-[27%] max-w-[140px] -translate-y-1/2 before:absolute before:-inset-[6%] before:rounded-full before:border before:border-[#85cfc85e] after:absolute after:-inset-[24%] after:rounded-full after:border after:border-[#85cfc82f] @max-[761px]:right-[5%] @max-[381px]:right-[1%] @max-[381px]:w-[24%]"
            >
              <ReadingMascot className="relative w-full drop-shadow-[0_9px_10px_#308c892a]" />
            </div>
          </section>
          {importResult && (
            <div
              role={importResult.failures.length ? 'alert' : 'status'}
              className="mb-4 flex items-start gap-3 rounded-lg border bg-muted/40 p-3 text-meta"
            >
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  成功导入 {importResult.succeeded} 篇
                  {importResult.failures.length > 0 &&
                    `，失败 ${importResult.failures.length} 篇`}
                  {importResult.skipped > 0 &&
                    `，已跳过 ${importResult.skipped} 篇`}
                </p>
                {importResult.failures.length > 0 && (
                  <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto wrap-anywhere text-destructive">
                    {importResult.failures.map(
                      ({ index, fileName, message }) => (
                        <li key={index}>
                          <bdi>{fileName}</bdi> — {message}
                        </li>
                      ),
                    )}
                  </ul>
                )}
                {onReturn && importResult.succeeded > 0 && (
                  <Button variant="outline" className="mt-2" onClick={onReturn}>
                    返回复述
                  </Button>
                )}
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="关闭导入结果"
                onClick={() => setImportResult(null)}
              >
                <X aria-hidden="true" />
              </Button>
            </div>
          )}
          {scope.kind === 'anonymous' &&
            total !== undefined &&
            total === 0 &&
            !loading && (
              <Button
                variant="outline"
                className="mb-4"
                disabled={importing}
                onClick={() => setSelecting(true)}
              >
                导入示例文档
              </Button>
            )}
          {selecting && (
            <Dialog
              open
              onOpenChange={open => {
                if (!open) closeSamples()
              }}
            >
              <DialogContent className="p-6">
                <DialogTitle>导入示例文档</DialogTitle>
                {samples.map(({ fileName, content }) => (
                  <Button
                    key={fileName}
                    variant="outline"
                    disabled={importing}
                    onClick={() =>
                      void handleImport([
                        new File([content], fileName, {
                          type: 'text/markdown',
                        }),
                      ])
                    }
                  >
                    {fileName.slice(0, -3)}
                  </Button>
                ))}
                {error && <p role="alert">{error}</p>}
                <Button
                  variant="ghost"
                  disabled={importing}
                  onClick={closeSamples}
                >
                  取消
                </Button>
              </DialogContent>
            </Dialog>
          )}
          <DocumentList
            documents={documents}
            tab={tab}
            query={query}
            sort={sort}
            loading={loading || (rows.length > 0 && !documents.length)}
            error={
              error ??
              (loading || !list.error ? null : errorMessage(list.error))
            }
            onTabChange={value => {
              if (tab !== value) {
                setError(null)
                setTab(value)
              }
            }}
            onQueryChange={value => {
              setError(null)
              setQuery(value)
            }}
            onSortChange={value => {
              if (sort !== value) {
                setError(null)
                setSort(value)
              }
            }}
            onToggleFavorite={handleToggleFavorite}
            onRename={handleRename}
            onDelete={setDeleteTarget}
            pendingDocumentIds={
              new Set([...pendingDocumentIds, ...writes.pendingIds])
            }
            onOpen={document =>
              navigate({
                to: '/knowledge/$documentId',
                params: { documentId: document.id },
              })
            }
          />
        </div>
      </main>
      <ConfirmDialog
        destructive
        open={deleteTarget !== null}
        title="删除文档？"
        description={`确定删除“${deleteTarget?.title ?? ''}”吗？此操作无法撤销。已有的复述快照、草稿和历史报告将保留。`}
        confirmLabel="确认删除"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
