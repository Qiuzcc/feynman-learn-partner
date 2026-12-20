import { useId, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { BookOpen, ChevronDown, Search, Star, Trash2 } from 'lucide-react'

import type {
  KnowledgeDocumentListOptions,
  KnowledgeDocumentSummary,
} from '@feynman-learn-partner/contracts'

export type DocumentListProps = {
  documents: KnowledgeDocumentSummary[]
  tab: KnowledgeDocumentListOptions['tab']
  query: string
  sort: KnowledgeDocumentListOptions['sort']
  loading: boolean
  error: string | null
  onTabChange: (tab: KnowledgeDocumentListOptions['tab']) => void
  onQueryChange: (query: string) => void
  onSortChange: (sort: KnowledgeDocumentListOptions['sort']) => void
  onToggleFavorite: (document: KnowledgeDocumentSummary) => void
  onDelete: (document: KnowledgeDocumentSummary) => void
  pendingDocumentIds?: ReadonlySet<string>
  onOpen?: (document: KnowledgeDocumentSummary) => void
}

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString('zh-CN')
}

export function DocumentList({
  documents,
  tab,
  query,
  sort,
  loading,
  error,
  onTabChange,
  onQueryChange,
  onSortChange,
  onToggleFavorite,
  onDelete,
  pendingDocumentIds,
  onOpen,
}: DocumentListProps) {
  const panelId = useId()
  const search = useRef<HTMLInputElement>(null)
  const allTab = useRef<HTMLButtonElement>(null)
  const favoritesTab = useRef<HTMLButtonElement>(null)
  const searching = Boolean(query.trim())
  const favorites = tab === 'favorites'
  const EmptyIcon = searching ? Search : favorites ? Star : BookOpen
  const result = searching
    ? `找到 ${documents.length} 篇文档`
    : favorites
      ? `已收藏 ${documents.length} 篇文档`
      : null

  return (
    <section className="min-w-0 text-meta" aria-label="知识库文档">
      <div className="flex items-center justify-between gap-3 @max-[571px]:flex-col @max-[571px]:items-stretch">
        <div
          role="tablist"
          aria-label="文档分类"
          className="flex w-fit shrink-0 gap-[3px] rounded-[10px] bg-muted p-[3px]"
        >
          {(['recent', 'favorites'] as const).map(value => (
            <button
              key={value}
              id={panelId + '-' + value}
              ref={value === 'recent' ? allTab : favoritesTab}
              type="button"
              role="tab"
              aria-selected={tab === value}
              aria-controls={panelId}
              tabIndex={tab === value ? 0 : -1}
              className="flex min-h-[30px] items-center gap-1.5 rounded-lg px-3.5 text-muted-foreground hover:text-primary focus-visible:outline-ring aria-selected:bg-background aria-selected:font-semibold aria-selected:text-primary aria-selected:shadow-sm"
              onClick={() => onTabChange(value)}
              onKeyDown={event => {
                if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')
                  return
                event.preventDefault()
                const target = value === 'recent' ? favoritesTab : allTab
                target.current?.focus()
                onTabChange(value === 'recent' ? 'favorites' : 'recent')
              }}
            >
              {value === 'recent' ? (
                '全部文档'
              ) : (
                <>
                  <Star className="size-3.5" aria-hidden="true" />
                  收藏
                </>
              )}
            </button>
          ))}
        </div>
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="relative shrink-0">
            <select
              aria-label="排序方式"
              value={sort}
              onChange={event =>
                onSortChange(
                  event.target.value as KnowledgeDocumentListOptions['sort'],
                )
              }
              className="min-h-9 appearance-none rounded-[10px] border bg-background py-1 pr-[34px] pl-2.5 focus-visible:outline-ring"
            >
              <option value="recent">按最近访问</option>
              <option value="created">按创建时间</option>
            </select>
            <ChevronDown
              className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
          </div>
          <div className="relative w-[220px] min-w-0 @max-[571px]:flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              ref={search}
              aria-label="搜索文档"
              value={query}
              onChange={event => onQueryChange(event.target.value)}
              placeholder="搜索标题或正文"
              className="min-h-9 w-full min-w-0 rounded-[10px] border bg-background py-1 pr-2 pl-9 placeholder:text-muted-foreground focus-visible:outline-ring"
            />
          </div>
        </div>
      </div>
      <div
        role="tabpanel"
        id={panelId}
        aria-labelledby={panelId + '-' + tab}
        className="mt-4"
      >
        {error && (
          <div
            role="alert"
            className="mb-4 rounded-lg border bg-destructive/10 p-3 wrap-anywhere text-destructive"
          >
            {error}
          </div>
        )}
        {loading ? (
          <p role="status" className="sr-only">
            正在加载文档
          </p>
        ) : (
          !error &&
          result && (
            <p role="status" className="mb-2 text-muted-foreground">
              {result}
            </p>
          )
        )}
        {documents.length === 0 &&
          !error &&
          (loading ? (
            <div
              aria-hidden="true"
              className="divide-y rounded-[14px] border motion-safe:animate-pulse"
            >
              {[0, 1, 2].map(row => (
                <div
                  key={row}
                  className="flex h-[68px] items-center gap-3 px-5"
                >
                  <div className="size-9 rounded-lg bg-muted" />
                  <div className="h-4 w-1/3 rounded bg-muted" />
                </div>
              ))}
            </div>
          ) : (
            <div className="grid justify-items-center gap-2 rounded-[14px] border px-3 py-11 text-center text-muted-foreground">
              <EmptyIcon className="size-8" aria-hidden="true" />
              <p className="font-medium text-foreground">
                {searching
                  ? '没有找到匹配的文档'
                  : favorites
                    ? '暂无收藏'
                    : '暂无文档'}
              </p>
              {searching ? (
                <Button
                  type="button"
                  variant="link"
                  className="text-meta"
                  onClick={() => {
                    onQueryChange('')
                    search.current?.focus()
                  }}
                >
                  清空搜索
                </Button>
              ) : favorites ? (
                <Button
                  type="button"
                  variant="link"
                  className="text-meta"
                  onClick={() => {
                    onTabChange('recent')
                    allTab.current?.focus()
                  }}
                >
                  查看全部文档
                </Button>
              ) : (
                <p>可导入 .md 或 .markdown 格式的文档</p>
              )}
            </div>
          ))}
        {documents.length > 0 ? (
          <table className="w-full table-fixed text-left text-body">
            <thead>
              <tr className="border-b">
                <th scope="col" className="px-2 py-2 font-medium">
                  标题
                </th>
                <th scope="col" className="w-32 px-2 py-2 font-medium">
                  创建时间
                </th>
                <th scope="col" className="w-32 px-2 py-2 font-medium">
                  最近访问
                </th>
                <th scope="col" className="w-20 px-2 py-2">
                  <span className="sr-only">操作</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {documents.map(document => (
                <tr
                  key={document.id}
                  className="hover:bg-muted/50 border-b"
                  onClick={event => event.stopPropagation()}
                >
                  <td
                    className="truncate px-2 py-3 font-medium"
                    title={document.title}
                  >
                    {onOpen ? (
                      <button
                        type="button"
                        aria-label={`打开 ${document.title}`}
                        className="hover:text-primary block max-w-full truncate text-left underline-offset-2 hover:underline"
                        onClick={() => onOpen(document)}
                      >
                        {document.title}
                      </button>
                    ) : (
                      document.title
                    )}
                  </td>
                  <td className="text-muted-foreground px-2 py-3">
                    {formatDate(document.createdAt)}
                  </td>
                  <td className="text-muted-foreground px-2 py-3">
                    {formatDate(document.lastAccessedAt)}
                  </td>
                  <td className="px-2 py-3">
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        aria-label={
                          document.favorite
                            ? `取消收藏 ${document.title}`
                            : `收藏 ${document.title}`
                        }
                        title={document.favorite ? '取消收藏' : '收藏'}
                        disabled={pendingDocumentIds?.has(document.id)}
                        className="text-muted-foreground hover:text-foreground rounded-md p-1.5 disabled:opacity-50"
                        onClick={event => {
                          event.stopPropagation()
                          onToggleFavorite(document)
                        }}
                      >
                        <Star
                          className="size-4"
                          aria-hidden="true"
                          fill={document.favorite ? 'currentColor' : 'none'}
                        />
                      </button>
                      <button
                        type="button"
                        aria-label={`删除 ${document.title}`}
                        title="删除"
                        disabled={pendingDocumentIds?.has(document.id)}
                        className="text-muted-foreground hover:text-destructive rounded-md p-1.5 disabled:opacity-50"
                        onClick={event => {
                          event.stopPropagation()
                          onDelete(document)
                        }}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </div>
    </section>
  )
}
