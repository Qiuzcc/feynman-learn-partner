import { Search, Star, Trash2 } from 'lucide-react'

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
  const resultLabel = `${documents.length} 个文档`

  return (
    <section className="flex h-full min-w-0 flex-col" aria-label="知识库文档">
      <div className="flex flex-wrap items-center gap-3 border-b p-4">
        <div role="tablist" aria-label="文档分类" className="flex gap-1">
          {(['recent', 'favorites'] as const).map(value => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              className="data-[selected=true]:bg-muted rounded-md px-3 py-1.5 text-body"
              data-selected={tab === value}
              onClick={() => onTabChange(value)}
            >
              {value === 'recent' ? '最近' : '收藏'}
            </button>
          ))}
        </div>
        <div className="relative min-w-48 flex-1">
          <Search
            className="text-muted-foreground pointer-events-none absolute top-2.5 left-2.5 size-4"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="搜索文档"
            value={query}
            onChange={event => onQueryChange(event.target.value)}
            placeholder="搜索标题或正文"
            className="w-full rounded-md border bg-transparent py-2 pr-3 pl-8 text-body"
          />
        </div>
        <select
          aria-label="排序方式"
          value={sort}
          onChange={event =>
            onSortChange(
              event.target.value as KnowledgeDocumentListOptions['sort'],
            )
          }
          className="rounded-md border bg-transparent px-2 py-2 text-body"
        >
          <option value="recent">按最近访问</option>
          <option value="created">按创建时间</option>
        </select>
        <span className="text-muted-foreground text-meta" aria-live="polite">
          {resultLabel}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-4">
        {error ? (
          <div
            role="alert"
            className="bg-destructive/10 text-destructive rounded-md border p-3 text-meta"
          >
            {error}
          </div>
        ) : null}
        {loading ? (
          <p role="status" className="text-muted-foreground text-meta">
            正在加载文档
          </p>
        ) : null}
        {!loading && !error && documents.length === 0 ? (
          <p className="text-muted-foreground text-body">
            {query.trim() ? '没有找到匹配的文档' : '暂无文档'}
          </p>
        ) : null}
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
