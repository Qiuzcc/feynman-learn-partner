import { LoadError, DelayedLoading } from '@/components/ui/feedback'
import { useId, useRef, useState } from 'react'
import { DocumentNameInput } from './document-name-input'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  BookOpen,
  ChevronDown,
  FileText,
  Pencil,
  Search,
  Star,
  Trash2,
} from 'lucide-react'

import type {
  KnowledgeDocumentListOptions,
  KnowledgeDocumentSummary,
} from '@/lib/http/rpc-types'

export type DocumentListProps = {
  documents: KnowledgeDocumentSummary[]
  tab: KnowledgeDocumentListOptions['tab']
  query: string
  sort: KnowledgeDocumentListOptions['sort']
  loading: boolean
  onRetry?: () => void
  error: string | null
  onTabChange: (tab: KnowledgeDocumentListOptions['tab']) => void
  onQueryChange: (query: string) => void
  onSortChange: (sort: KnowledgeDocumentListOptions['sort']) => void
  onToggleFavorite: (document: KnowledgeDocumentSummary) => void
  onRename: (id: string, title: string) => Promise<boolean> | void
  onDelete: (document: KnowledgeDocumentSummary) => void
  pendingDocumentIds?: ReadonlySet<string>
  onOpen?: (document: KnowledgeDocumentSummary) => void
}

const fullDate = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
})
const shortDate = new Intl.DateTimeFormat('zh-CN', {
  month: 'long',
  day: 'numeric',
})
const clock = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function formatCreated(value: string): string {
  return fullDate.format(new Date(value))
}

function formatVisited(value: string, now = new Date()): string {
  const date = new Date(value)
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  let day: string
  if (date.toDateString() === now.toDateString()) day = '今天'
  else if (date.toDateString() === yesterday.toDateString()) day = '昨天'
  else
    day = (
      date.getFullYear() === now.getFullYear() ? shortDate : fullDate
    ).format(date)
  return day + ' ' + clock.format(date)
}

export function DocumentList({
  documents,
  tab,
  query,
  sort,
  loading,
  error,
  onRetry,
  onTabChange,
  onQueryChange,
  onSortChange,
  onToggleFavorite,
  onRename,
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
              className="min-h-9 w-full min-w-0 rounded-[10px] border bg-background py-1 pr-2 pl-9 placeholder:text-muted-foreground focus-visible:outline-ring @max-[381px]:pl-8 @max-[381px]:pr-1 @max-[381px]:placeholder:text-caption"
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
        {error &&
          (onRetry && !documents.length ? (
            <LoadError
              title="文档列表加载失败"
              detail={error}
              retry={onRetry}
            />
          ) : (
            <div
              role="alert"
              className="mb-4 rounded-lg border bg-destructive/10 p-3 wrap-anywhere text-destructive"
            >
              {error}{' '}
              {onRetry && (
                <button
                  type="button"
                  className="ml-2 font-medium underline"
                  onClick={onRetry}
                >
                  重试
                </button>
              )}
            </div>
          ))}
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
            <DelayedLoading>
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
            </DelayedLoading>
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
        {documents.length > 0 && (
          <div className="overflow-hidden rounded-[14px] border">
            <table
              aria-label="文档列表"
              className="w-full table-fixed text-left text-muted-foreground"
            >
              <thead className="bg-muted/50 text-caption">
                <tr className="h-[37px] [&>th]:font-medium">
                  <th scope="col" className="pl-5 @max-[571px]:pl-3">
                    文档名称
                  </th>
                  <th
                    scope="col"
                    className="w-[174px] @max-[891px]:w-[8.5rem] @max-[761px]:hidden"
                  >
                    创建时间
                  </th>
                  <th
                    scope="col"
                    className="w-[180px] @max-[891px]:w-[9rem] @max-[571px]:hidden"
                  >
                    最近访问
                  </th>
                  <th
                    scope="col"
                    className="w-[134px] pr-5 text-right @max-[891px]:w-[122px] @max-[571px]:w-[114px] @max-[571px]:pr-3"
                  >
                    操作
                  </th>
                </tr>
              </thead>
              <tbody>
                {documents.map(document => (
                  <DocumentRow
                    key={document.id}
                    document={document}
                    sort={sort}
                    onOpen={onOpen}
                    pending={pendingDocumentIds?.has(document.id)}
                    onToggleFavorite={onToggleFavorite}
                    onRename={onRename}
                    onDelete={onDelete}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}

type DocumentRowProps = Pick<
  DocumentListProps,
  'sort' | 'onOpen' | 'onToggleFavorite' | 'onRename' | 'onDelete'
> & {
  document: KnowledgeDocumentSummary
  pending?: boolean
}

function DocumentRow({
  document,
  sort,
  onOpen,
  pending,
  onToggleFavorite,
  onRename,
  onDelete,
}: DocumentRowProps) {
  const [renaming, setRenaming] = useState(false)
  const created = (
    <time dateTime={document.createdAt}>
      {formatCreated(document.createdAt)}
    </time>
  )
  const visited = (
    <time dateTime={document.lastAccessedAt}>
      {formatVisited(document.lastAccessedAt)}
    </time>
  )
  const name = (
    <>
      <span className="grid h-[38px] w-[34px] shrink-0 place-items-center rounded-[9px] bg-blue-50 text-blue-500 dark:bg-blue-400/15 dark:text-blue-400 @max-[571px]:absolute @max-[571px]:top-1/2 @max-[571px]:left-0 @max-[571px]:-translate-y-1/2">
        <FileText className="size-[19px]" aria-hidden="true" />
      </span>
      <span className="truncate">{document.title}</span>
    </>
  )
  const nameClass =
    'flex max-w-full items-center gap-3 text-left font-semibold text-foreground @max-[571px]:pl-[42px]'

  return (
    <tr className="h-[68px] border-t transition-colors hover:bg-muted/40 focus-within:bg-muted/40">
      <td
        className="py-2 pr-6 pl-5 @max-[891px]:pr-3.5 @max-[571px]:pr-1.5 @max-[571px]:pl-3"
        title={document.title}
      >
        <div className="relative">
          {renaming ? (
            <DocumentNameInput
              title={document.title}
              onClose={() => setRenaming(false)}
              onSave={title => onRename(document.id, title)}
            />
          ) : onOpen ? (
            <button
              type="button"
              aria-label={`打开 ${document.title}`}
              className={cn(
                nameClass,
                'rounded-md hover:text-primary focus-visible:outline-ring',
              )}
              onClick={() => onOpen(document)}
            >
              {name}
            </button>
          ) : (
            <div className={nameClass}>{name}</div>
          )}
          <span className="mt-0.5 hidden truncate pl-[42px] text-caption font-normal text-muted-foreground @max-[571px]:block">
            {sort === 'created' ? <>创建 {created}</> : <>访问 {visited}</>}
          </span>
        </div>
      </td>
      <td className="pr-6 @max-[891px]:pr-3.5 @max-[761px]:hidden">
        {created}
      </td>
      <td className="pr-6 @max-[891px]:pr-3.5 @max-[571px]:hidden">
        {visited}
      </td>
      <td className="pr-5 @max-[571px]:pr-3">
        <div className="flex justify-end">
          <button
            type="button"
            aria-label={`${document.favorite ? '取消收藏' : '收藏'} ${document.title}`}
            aria-pressed={document.favorite}
            title={document.favorite ? '取消收藏' : '收藏'}
            disabled={pending}
            className="grid size-[34px] shrink-0 place-items-center rounded-lg hover:bg-muted hover:text-foreground focus-visible:outline-ring disabled:opacity-50"
            onClick={event => {
              event.stopPropagation()
              onToggleFavorite(document)
            }}
          >
            <Star
              className={cn(
                'size-[17px]',
                document.favorite && 'fill-[#ffcb51] text-[#e7a420]',
              )}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            aria-label={`重命名 ${document.title}`}
            title="重命名"
            disabled={pending || renaming}
            className="grid size-[34px] shrink-0 place-items-center rounded-lg hover:bg-muted hover:text-foreground focus-visible:outline-ring disabled:opacity-50"
            onClick={event => {
              event.stopPropagation()
              setRenaming(true)
            }}
          >
            <Pencil className="size-[16px]" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={`删除 ${document.title}`}
            title="删除"
            disabled={pending}
            className="grid size-[34px] shrink-0 place-items-center rounded-lg hover:bg-muted hover:text-destructive focus-visible:text-destructive focus-visible:outline-ring disabled:opacity-50"
            onClick={event => {
              event.stopPropagation()
              onDelete(document)
            }}
          >
            <Trash2 className="size-[17px]" aria-hidden="true" />
          </button>
        </div>
      </td>
    </tr>
  )
}
