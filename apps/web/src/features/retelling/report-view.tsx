import { useOptionalWorkspaceScope } from '@/components/workspace/workspace-scope'
import { downloadMarkdown } from '@/lib/download-markdown'
import { reportMarkdown } from './report-markdown'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import type { KnowledgePoint, Report } from '@feynman-learn-partner/contracts'
import type { SessionSummary } from '@/lib/http/rpc-types'

const statuses = [
  { key: 'mastered', name: '已掌握', color: 'bg-[#319a89]' },
  { key: 'partial', name: '理解不充分', color: 'bg-[#ecae45]' },
  { key: 'misunderstood', name: '存在误解', color: 'bg-[#e6786a]' },
  {
    key: 'unverified',
    name: '尚未验证',
    color: 'bg-[#dce3ef] dark:bg-slate-500',
  },
] as const

export function StatusBar({
  counts,
}: {
  counts: SessionSummary['statusCounts']
}) {
  return (
    <span
      role="img"
      aria-label={statuses
        .map(s => s.name + ' ' + counts[s.key] + ' 项')
        .join('，')}
      className="mt-1.5 flex h-1.5 gap-[3px]"
    >
      {statuses.map(
        ({ key, color }) =>
          counts[key] > 0 && (
            <span
              key={key}
              className={'rounded-full ' + color}
              style={{ flex: counts[key] }}
            />
          ),
      )}
    </span>
  )
}

function countStatuses(points: KnowledgePoint[]) {
  const counts = { mastered: 0, partial: 0, misunderstood: 0, unverified: 0 }
  for (const point of points) counts[point.status]++
  return counts
}

export function ReportView({
  title,
  report,
  previous,
}: {
  title: string
  report: Report & { transcript?: string[] }
  previous?: Report
}) {
  const scope = useOptionalWorkspaceScope()
  const [failed, setFailed] = useState(false)
  return (
    <div className="grid min-w-0 gap-6 wrap-anywhere sm:grid-cols-2">
      <section className="space-y-4">
        <h2 className="text-title font-bold">
          已掌握 {report.mastered} / {report.total} 项
        </h2>
        <Button
          variant="outline"
          onClick={() => {
            if (scope?.signal.aborted) return
            try {
              downloadMarkdown({
                title: title + '-第' + report.round + '轮复述报告',
                content: reportMarkdown(title, report),
              })
              setFailed(false)
            } catch {
              setFailed(true)
            }
          }}
        >
          导出 Markdown
        </Button>
        {failed && <p role="alert">导出失败，请重试</p>}
        <StatusBar counts={countStatuses(report.knowledgePoints)} />
        <div className="space-y-1 rounded-xl bg-teal-500/10 p-4 leading-relaxed">
          <h3 className="font-semibold">讲解反馈</h3>
          <p>{report.summary}</p>
          {previous && report.changes && (
            <>
              <h3 className="pt-2 font-semibold">本轮变化</h3>
              <p>{report.changes}</p>
            </>
          )}
        </div>
        {report.followUpQuestions.length > 0 ? (
          <div className="space-y-2 rounded-xl bg-primary-soft p-4">
            <h3 className="font-semibold">下一道追问</h3>
            {report.followUpQuestions.map((q, i) => (
              <p key={i}>{q}</p>
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground">这轮没有新的追问。</p>
        )}
      </section>
      <section className="sm:border-l sm:pl-6">
        <h3 className="font-semibold">本轮知识点</h3>
        {report.knowledgePoints.map(point => {
          const status = statuses.find(s => s.key === point.status)!
          return (
            <div key={point.id} className="border-b py-2.5">
              <div className="flex justify-between gap-3">
                <b className="font-medium">{point.name}</b>
                <span className="flex shrink-0 items-center gap-1 text-caption">
                  <i className={'size-2 rounded-full ' + status.color} />
                  {status.name}
                </span>
              </div>
              <p className="mt-1 text-muted-foreground">{point.reason}</p>
            </div>
          )
        })}
        {!!report.transcript?.length && (
          <details key={report.id} className="mt-4">
            <summary className="cursor-pointer text-primary">
              查看本轮转写
            </summary>
            {report.transcript.map((t, i) => (
              <p key={i} className="mt-2 border-l-2 pl-3 whitespace-pre-wrap">
                {t}
              </p>
            ))}
          </details>
        )}
      </section>
    </div>
  )
}
