import { useEffect, useRef, useState } from 'react'
import type { Report, SessionView } from '@feynman-learn-partner/contracts'
import type { FinishResult } from '@/lib/http/rpc-types'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import { retellingApi } from './api'

function useFinish(id: string, report: Report) {
  const scope = useWorkspaceScope()
  const request = useRef<AbortController | undefined>(undefined)
  const [status, setStatus] = useState<
    FinishResult['memoryStatus'] | 'saving' | 'failed'
  >()
  useEffect(() => () => request.current?.abort(), [scope])
  async function submit() {
    if (request.current || scope.signal.aborted) return
    const controller = new AbortController()
    request.current = controller
    const signal = AbortSignal.any([controller.signal, scope.signal])
    setStatus('saving')
    try {
      const api = retellingApi({
        ...scope,
        signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
      })
      const result = await api.finish(id, report.id, report.transcriptVersion)
      if (!signal.aborted) setStatus(result.memoryStatus)
    } catch {
      if (!signal.aborted) setStatus('failed')
    } finally {
      request.current = undefined
    }
  }
  return { status, submit }
}

export function MemoryRetry({ id, report }: { id: string; report: Report }) {
  const { status, submit } = useFinish(id, report)
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-primary-soft px-4 py-2">
      <span role="status">
        {status === 'synced'
          ? '学习记忆已更新'
          : status === 'failed'
            ? '同步失败，报告已保存。'
            : '报告已保存，学习记忆待同步。'}
      </span>
      {status !== 'synced' && (
        <Button
          variant="outline"
          disabled={status === 'saving'}
          onClick={submit}
        >
          {status === 'saving' ? '同步中…' : '重试同步'}
        </Button>
      )}
    </div>
  )
}

export function FinishDialog({
  session,
  report,
  close,
  history,
  onBack,
}: {
  session: SessionView
  report: Report
  close: () => void
  history: () => void
  onBack: () => void
}) {
  const { status, submit } = useFinish(session.id, report)
  const completed = status === 'synced' || status === 'pending'
  const busy = status === 'saving'
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !busy) {
          if (completed) onBack()
          else close()
        }
      }}
    >
      <DialogContent
        showCloseButton={!busy}
        className="max-h-[90dvh] overflow-auto rounded-2xl p-6 wrap-anywhere sm:max-w-lg"
      >
        <DialogTitle>{completed ? '复述完成' : '确认结束复述'}</DialogTitle>
        <div>
          <h2 className="text-title font-semibold">{session.title}</h2>
          <p className="mt-1 text-muted-foreground">
            {session.segments.length} 段转写 · 第 {report.round} 轮评估 · 已掌握{' '}
            {report.mastered} / {report.total} 项
          </p>
        </div>
        <div className="space-y-1 rounded-xl bg-primary-soft p-4 leading-relaxed">
          <h3 className="font-semibold">学习记忆摘要</h3>
          <p>{report.summary}</p>
        </div>
        {completed ? (
          <p role="status">
            {status === 'pending'
              ? '报告已保存，学习记忆待同步。可在历史报告中重试同步。'
              : '学习记忆已更新。所有轮次都可以在历史报告中查看。'}
          </p>
        ) : (
          <>
            <p>
              将按最后一轮报告更新学习记忆和首页统计。本次复述只计一次，所有轮次都可以在历史报告中查看。
            </p>
            {status === 'failed' && (
              <p role="alert">
                暂时无法确认结束结果。请重试或返回概览查看最新记录。
              </p>
            )}
          </>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {completed ? (
            <Button onClick={onBack}>返回概览</Button>
          ) : (
            <>
              <Button variant="outline" disabled={busy} onClick={history}>
                返回报告
              </Button>
              <Button disabled={busy} onClick={submit}>
                {busy ? '正在更新…' : '结束并更新记忆'}
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
