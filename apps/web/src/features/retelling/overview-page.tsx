import { Skeleton } from '@/components/ui/skeleton'
import {
  LoadError,
  DelayedLoading,
  LoadingState,
} from '@/components/ui/feedback'
import { ReadingMascot } from '@/components/mascots/reading-mascot'
import { usePageReady } from '@/components/workspace/page-ready'
import { useState } from 'react'
import {
  CalendarDays,
  ChevronRight,
  Clock3,
  FileText,
  Mic,
  Play,
  Search,
  Target,
} from 'lucide-react'
import type { Overview, SessionDetail } from '@/lib/http/rpc-types'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import {
  loadHistory,
  loadOverview,
  loadSession,
  useRetellingQuery,
} from './api'
import { ListeningMascot } from '@/components/mascots/listening-mascot'
import { PrepareDialog } from './prepare-dialog'
import { ReportView, StatusBar } from './report-view'
import { MemoryRetry } from './finish-dialog'

type Doc = Overview['documents'][number]
type Day = Overview['days'][number]
type Panel =
  | { kind: 'day'; day: Day }
  | { kind: 'prepare'; doc: Doc }
  | { kind: 'history'; doc: Doc; sessionId: string }
const selectStyle =
  'max-w-full rounded-lg border bg-background px-2.5 py-1.5 text-meta leading-5'
const columns =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 @2xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)_auto] @4xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)_minmax(120px,0.7fr)_90px] @4xl:gap-x-6 @4xl:px-5'

function stamp(at: string) {
  const date = new Date(at)
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)
  const day =
    date.toDateString() === today.toDateString()
      ? '今天'
      : date.toDateString() === yesterday.toDateString()
        ? '昨天'
        : date.toLocaleDateString('zh-CN', {
            month: 'long',
            day: 'numeric',
            year:
              date.getFullYear() === today.getFullYear()
                ? undefined
                : 'numeric',
          })
  return (
    day +
    ' ' +
    date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  )
}

function recommendation(docs: Doc[]) {
  const drafts = docs.filter(d => d.draftId)
  if (drafts.length)
    return drafts.sort((a, b) =>
      (b.draftUpdatedAt ?? '').localeCompare(a.draftUpdatedAt ?? ''),
    )[0]
  return docs
    .filter(d => !d.deleted)
    .sort((a, b) =>
      (b.latest?.finishedAt ?? '').localeCompare(a.latest?.finishedAt ?? ''),
    )[0]
}

function Suggestion({ doc, start }: { doc?: Doc; start: (doc: Doc) => void }) {
  const draft = doc?.draftId
  const Icon = draft ? Clock3 : Target
  const ActionIcon = draft ? Play : Mic
  return (
    <section className="relative isolate flex min-h-[209px] min-w-0 flex-col items-start overflow-hidden rounded-2xl border border-blue-100 bg-[radial-gradient(ellipse_at_88%_28%,#dcf7f7,transparent_58%),linear-gradient(115deg,#f3f7ff,#e7f0ff)] px-6 py-5 dark:border-border dark:bg-[radial-gradient(ellipse_at_88%_28%,#184749,transparent_58%),linear-gradient(115deg,#202633,#222c43)]">
      <div className="flex items-center gap-2 text-meta font-semibold text-primary">
        <Icon className="size-4" />
        {draft ? '未完成的复述' : '下次可以讲讲'}
      </div>
      <h2 className="mt-3.5 mb-1 max-w-3/4 truncate text-title font-bold">
        {doc?.title ?? '从知识库选择文档'}
      </h2>
      <p className="mb-4 line-clamp-2 max-w-[72%] text-meta text-slate-600 dark:text-slate-300">
        {draft
          ? '草稿已保存，可以接着上次的进度讲。'
          : (doc?.latest?.followUpQuestions[0] ??
            '试着把这篇文档的核心内容讲给我听。')}
      </p>
      {doc ? (
        <Button
          className="mt-auto h-10 px-4 text-meta font-semibold"
          onClick={() => start(doc)}
        >
          <ActionIcon />
          {draft ? '继续复述' : '开始复述'}
        </Button>
      ) : (
        <a
          href="#/knowledge"
          className="mt-auto rounded-lg bg-primary px-4 py-2.5 text-meta font-semibold text-primary-foreground"
        >
          前往知识库
        </a>
      )}
      <div className="absolute top-[47%] right-[4%] -z-10 grid aspect-square w-[23%] -translate-y-1/2 place-items-center before:absolute before:-inset-[15%] before:rounded-full before:border before:border-[#85cfc85e] after:absolute after:-inset-[36%] after:rounded-full after:border after:border-[#85cfc82f]">
        <ListeningMascot className="h-auto w-full drop-shadow-[0_9px_10px_#308c892a]" />
      </div>
    </section>
  )
}

function Week({
  overview,
  onDay,
}: {
  overview: Overview
  onDay: (day: Day) => void
}) {
  const { days, documents, completedDocumentCount } = overview
  const peak = Math.max(...days.map(d => d.count))
  const total = days.reduce((sum, d) => sum + d.count, 0)
  return (
    <section className="flex min-w-0 flex-col rounded-2xl border px-6 py-5 text-meta text-muted-foreground">
      <div className="mb-2.5 grid grid-cols-2">
        <div>
          已复述文档
          <div aria-label="已复述文档" className="mt-1">
            <strong className="text-stat text-foreground">
              {completedDocumentCount}
            </strong>{' '}
            / {documents.length} 篇
          </div>
        </div>
        <div className="border-l pl-6">
          近 7 天复述
          <div aria-label="近 7 天复述" className="mt-1">
            <strong className="text-stat text-foreground">{total}</strong> 次
          </div>
        </div>
      </div>
      <div className="mt-auto flex h-[93px] gap-1">
        {days.map((day, i) => (
          <button
            key={day.date}
            aria-label={day.date + ' 完成 ' + day.count + ' 次'}
            onClick={() => onDay(day)}
            className="group flex flex-1 flex-col items-center justify-end gap-0.5 rounded-lg text-caption last:text-primary hover:bg-primary-soft/50"
          >
            <b className="text-caption">{day.count || ''}</b>
            <i
              className="w-[48%] max-w-[30px] rounded-t-[5px] rounded-b-[2px] bg-[#b0c9ff] group-last:bg-[#3469e7] group-hover:bg-[#3469e7] dark:bg-blue-400/50 dark:group-last:bg-blue-400"
              style={{
                height: day.count ? Math.max(3, (day.count / peak) * 52) : 3,
              }}
            />
            {i === 6
              ? '今天'
              : '周' +
                '日一二三四五六'[new Date(day.date + 'T12:00:00').getDay()]}
          </button>
        ))}
      </div>
    </section>
  )
}

function Documents({
  guest,
  docs,
  start,
  history,
}: {
  guest?: boolean
  docs: Doc[]
  start: (doc: Doc, action?: 'new') => void
  history: (doc: Doc, id: string) => void
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const search = query.trim().toLowerCase()
  const filtered = docs.filter(
    d =>
      d.title.toLowerCase().includes(search) &&
      (filter === 'all' ||
        (filter === 'draft'
          ? d.draftId
          : filter === 'done'
            ? d.latest
            : !d.latest)),
  )
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-title font-bold">
          {guest ? '选择复述材料' : '我的文档'}{' '}
          <span className="text-meta font-normal text-muted-foreground">
            · {docs.length} 篇
          </span>
        </h2>
        <div className="flex min-w-0 items-center gap-2.5">
          <select
            aria-label="筛选文档"
            className={selectStyle}
            value={filter}
            onChange={e => setFilter(e.target.value)}
          >
            <option value="all">全部状态</option>
            <option value="draft">有草稿</option>
            <option value="done">已复述</option>
            <option value="new">未复述</option>
          </select>
          <label className="flex h-9 w-44 min-w-0 items-center gap-2.5 rounded-lg border px-2.5 text-meta focus-within:border-primary">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              className="min-w-0 outline-none"
              type="search"
              placeholder="搜索文档"
              aria-label="搜索文档"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </label>
        </div>
      </div>
      <div className="overflow-hidden rounded-xl border text-meta">
        <div
          className={cn(
            columns,
            'bg-muted/45 py-2.5 text-caption text-muted-foreground',
          )}
        >
          <span>文档名称</span>
          <span className="hidden @2xl:block">最近一次评估</span>
          <span className="hidden @4xl:block">最近完成</span>
          <span className="text-right">操作</span>
        </div>
        {filtered.map(doc => {
          const { latest, draftId } = doc
          const view = () => (latest ? history(doc, latest.id) : start(doc))
          return (
            <div
              key={doc.documentId}
              className={cn(
                columns,
                'min-h-[76px] border-t py-3.5 hover:bg-muted/30',
              )}
            >
              <button
                className="flex min-w-0 items-center gap-3 text-left"
                onClick={view}
              >
                <span className="grid h-[38px] w-[34px] shrink-0 place-items-center rounded-[9px] bg-blue-50 text-blue-500 dark:bg-primary-soft dark:text-primary">
                  <FileText className="size-[19px]" />
                </span>
                <span className="min-w-0">
                  <strong className="block truncate text-meta font-semibold">
                    {doc.title}
                  </strong>
                  <span className="mt-0.5 block text-caption text-muted-foreground">
                    {draftId ? (
                      <b className="text-primary">草稿</b>
                    ) : latest ? (
                      doc.completedCount + ' 次复述'
                    ) : (
                      '尚未复述'
                    )}
                    {doc.deleted && ' · 原文已删除'}
                  </span>
                </span>
              </button>
              {latest ? (
                <button
                  onClick={view}
                  className="row-start-2 min-w-0 text-left @2xl:row-start-auto"
                  aria-label={'查看' + doc.title + '的报告'}
                >
                  已掌握 {latest.mastered} / {latest.total} 项
                  <StatusBar counts={latest.statusCounts} />
                </button>
              ) : (
                <span className="hidden text-muted-foreground @2xl:block">
                  完成首次复述后显示
                </span>
              )}
              <span className="hidden text-muted-foreground @4xl:block">
                {latest ? stamp(latest.finishedAt) : '—'}
              </span>
              <div className="flex flex-col items-end gap-1.5 justify-self-end">
                <button
                  onClick={draftId ? () => start(doc) : view}
                  className="flex items-center gap-0.5 font-semibold text-primary"
                >
                  {draftId ? '继续复述' : latest ? '查看报告' : '开始复述'}
                  <ChevronRight className="size-4" />
                </button>
                {draftId && !doc.deleted && (
                  <button
                    onClick={() => start(doc, 'new')}
                    className="text-caption text-muted-foreground hover:text-primary"
                  >
                    按当前原文新建
                  </button>
                )}
              </div>
            </div>
          )
        })}
        {!filtered.length && (
          <p className="border-t p-8 text-center text-muted-foreground">
            {docs.length ? '没有符合条件的文档' : '知识库暂无文档'}
          </p>
        )}
      </div>
    </>
  )
}

function Rounds({ session }: { session: SessionDetail }) {
  const [roundId, setRoundId] = useState(session.finalReportId)
  const reports = session.reports
  const finalReport = reports.find(r => r.id === session.finalReportId)
  const index = reports.findIndex(r => r.id === roundId)
  const report = reports[index]
  if (!report) return <p role="alert">找不到本次复述的报告。</p>
  return (
    <>
      <select
        aria-label="查看历轮报告"
        className={cn(selectStyle, 'w-fit')}
        value={report.id}
        onChange={e => setRoundId(e.target.value)}
      >
        {reports.map(r => (
          <option value={r.id} key={r.id}>
            第 {r.round} 轮 · {r.mastered} / {r.total} 项已掌握
          </option>
        ))}
      </select>
      <div className="min-w-0 sm:col-span-2">
        {session.memoryStatus === 'pending' && finalReport && (
          <div hidden={report.id !== finalReport.id}>
            <MemoryRetry id={session.id} report={finalReport} />
          </div>
        )}
        <ReportView
          title={session.title}
          report={report}
          previous={reports[index - 1]}
        />
      </div>
    </>
  )
}

function History({
  doc,
  sessionId,
  start,
  close,
}: {
  doc: Doc
  sessionId: string
  start: (doc: Doc) => void
  close: () => void
}) {
  const [id, setId] = useState(sessionId)
  const history = useRetellingQuery(loadHistory, doc.documentId)
  const session = useRetellingQuery(loadSession, id)
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) close()
      }}
    >
      <DialogContent className="max-h-[90dvh] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-[min(870px,calc(100%-3rem))]">
        <DialogTitle className="truncate border-b px-6 py-3.5 pr-12 leading-normal">
          {session.data?.title ?? doc.title} · 历史报告
        </DialogTitle>
        <div className="grid min-h-0 min-w-0 gap-4 items-start overflow-y-auto overscroll-contain p-6 sm:grid-cols-[auto_minmax(0,1fr)]">
          {history.failed ? (
            <Button variant="outline" onClick={history.retry}>
              重试加载历史
            </Button>
          ) : (
            <select
              disabled={!history.data}
              className={selectStyle}
              aria-label="切换复述记录"
              value={id}
              onChange={e => setId(e.target.value)}
            >
              {history.data?.map((item, i, items) => (
                <option value={item.id} key={item.id}>
                  {stamp(item.finishedAt)} · 第 {items.length - i} 次复述
                </option>
              ))}
            </select>
          )}
          {session.failed ? (
            <LoadError
              compact
              title="报告加载失败"
              action="重试加载报告"
              retry={session.retry}
            />
          ) : session.data ? (
            <Rounds key={id} session={session.data} />
          ) : (
            <DelayedLoading>
              <LoadingState>正在加载报告…</LoadingState>
            </DelayedLoading>
          )}
        </div>
        <div className="flex justify-end gap-3 border-t px-6 py-3.5">
          <Button variant="ghost" onClick={close}>
            返回
          </Button>
          {(doc.draftId || !doc.deleted) && (
            <Button onClick={() => start(doc)}>
              <Mic />
              {doc.draftId ? '继续复述' : '再次复述'}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function OverviewPage({
  onImportSample,
  onOpen,
}: {
  onImportSample?: () => void
  onOpen: (id: string) => void
}) {
  const [panel, setPanel] = useState<Panel | null>(null)
  const today = new Date()
  const { data, failed, retry } = useRetellingQuery(
    loadOverview,
    today.toLocaleDateString('sv-SE'),
  )
  usePageReady(!!data && !failed)
  if (failed)
    return (
      <LoadError
        title="学习概览加载失败"
        detail="请检查网络连接后重试。"
        retry={retry}
      />
    )
  if (!data)
    return (
      <DelayedLoading>
        <div
          role="status"
          className="@container min-h-0 flex-1 overflow-hidden"
        >
          <span className="sr-only">正在加载学习概览…</span>
          <div className="mx-auto mt-8 max-w-[1192px] px-4 @2xl:px-9">
            {onImportSample ? (
              <Skeleton className="mb-7 h-44 rounded-2xl" />
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <Skeleton className="h-7 w-28" />
                  <Skeleton className="h-4 w-32" />
                </div>
                <div className="mt-5 mb-8 grid gap-[18px] @4xl:grid-cols-[1.25fr_1fr]">
                  <Skeleton className="h-[209px] rounded-2xl" />
                  <Skeleton className="h-[209px] rounded-2xl" />
                </div>
              </>
            )}
            <div className="mb-4 flex items-center justify-between">
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-9 w-44" />
            </div>
            <div className="overflow-hidden rounded-xl border">
              <Skeleton className="h-10 rounded-none" />
              {[0, 1, 2].map(row => (
                <div key={row} className={cn(columns, 'min-h-[76px] border-t')}>
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="hidden h-4 w-3/5 @2xl:block" />
                  <Skeleton className="hidden h-4 w-2/3 @4xl:block" />
                  <Skeleton className="h-8 w-20 justify-self-end" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </DelayedLoading>
    )
  const docs = data.documents
  function start(doc: Doc, action?: 'new') {
    if (doc.draftId && action !== 'new') onOpen(doc.draftId)
    else if (!doc.deleted) setPanel({ kind: 'prepare', doc })
  }
  const history = (doc: Doc, sessionId: string) =>
    setPanel({ kind: 'history', doc, sessionId })
  const close = () => setPanel(null)
  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto">
      <main className="mx-auto mt-8 mb-16 max-w-[1192px] px-4 @2xl:px-9">
        {onImportSample ? (
          <section className="mb-7 flex items-center gap-4 rounded-2xl bg-linear-to-br from-primary-soft to-teal-500/10 p-5 @lg:p-8">
            <ListeningMascot className="w-20 shrink-0 @lg:w-28" />
            <div>
              <h1 className="text-title font-bold">准备好讲给我听了吗？</h1>
              <p className="mt-2 text-meta text-muted-foreground">
                选一篇知识文档，讲完后我会给你反馈和追问。
              </p>
            </div>
          </section>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <h1 className="text-page font-bold tracking-tight">学习概览</h1>
              <span className="flex items-center gap-2 text-meta text-muted-foreground">
                <CalendarDays className="size-4" />
                {today.toLocaleDateString('zh-CN', {
                  month: 'long',
                  day: 'numeric',
                  weekday: 'long',
                })}
              </span>
            </div>
            <div className="mt-5 mb-8 grid gap-[18px] @4xl:grid-cols-[1.25fr_1fr]">
              <Suggestion doc={recommendation(docs)} start={start} />
              <Week
                overview={data}
                onDay={day => setPanel({ kind: 'day', day })}
              />
            </div>
          </>
        )}
        {onImportSample && !docs.length ? (
          <>
            <h2 className="text-title font-bold">选择复述材料</h2>
            <section className="mt-4 flex flex-col items-center gap-3 rounded-xl border px-5 py-8 text-center">
              <ReadingMascot className="w-24" />
              <h3 className="font-semibold">还没有知识文档</h3>
              <p className="text-meta text-muted-foreground">
                从对话生成知识文档，或在知识库导入 Markdown 后开始复述。
              </p>
              <Button onClick={onImportSample}>导入示例文档</Button>
            </section>
          </>
        ) : (
          <Documents
            guest={!!onImportSample}
            docs={docs}
            start={start}
            history={history}
          />
        )}
      </main>
      {panel?.kind === 'prepare' && (
        <PrepareDialog
          documentId={panel.doc.documentId}
          title={panel.doc.title}
          onClose={close}
          onOpen={onOpen}
        />
      )}
      {panel?.kind === 'history' && (
        <History
          doc={panel.doc}
          sessionId={panel.sessionId}
          start={start}
          close={close}
        />
      )}
      {panel?.kind === 'day' && (
        <Dialog
          open
          onOpenChange={open => {
            if (!open) close()
          }}
        >
          <DialogContent className="max-h-[90dvh] overflow-y-auto p-6 sm:max-w-lg">
            <DialogTitle>{panel.day.date} · 复述记录</DialogTitle>
            {panel.day.sessions.map(s => (
              <button
                className="flex items-center gap-3 rounded-lg border p-3 text-left hover:bg-accent"
                key={s.id}
                onClick={() => {
                  const doc = docs.find(d => d.documentId === s.documentId)
                  if (doc) history(doc, s.id)
                }}
              >
                <FileText className="size-5 shrink-0 text-primary" />
                <span className="min-w-0 flex-1 wrap-anywhere">
                  {s.title}
                  <span className="block text-muted-foreground">
                    {stamp(s.finishedAt)} 完成
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0" />
              </button>
            ))}
            {!panel.day.count && <p>这一天没有已完成的复述。</p>}
            <Button
              className="justify-self-end"
              variant="outline"
              onClick={close}
            >
              返回概览
            </Button>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
