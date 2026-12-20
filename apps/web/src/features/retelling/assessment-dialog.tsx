import { useState } from 'react'
import { Mic } from 'lucide-react'
import type { SessionView } from '@feynman-learn-partner/contracts'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { FinishDialog } from './finish-dialog'
import { ReportView } from './report-view'
import type { useRetelling } from './use-retelling'

type Room = ReturnType<typeof useRetelling>

const failureMessages = {
  tooLong:
    '原文和转写等内容超出模型的上下文容量。请先在设置中选择上下文更大的默认模型，再提交评估。',
  model: '请先在设置中配置可用的默认模型，再提交评估。',
  busy: '本轮正在评估，请稍后重新加载查看结果。',
  unconfirmed: '有文字尚未确认，请返回复述，补讲未保存的部分。',
  conflict: '复述内容已变化或仍在录音，请重新加载后再操作。',
  retry: '请检查网络和默认模型设置后重试。',
}

export function AssessmentDialog({
  room,
  onBack,
}: {
  room: Room
  onBack: () => void
}) {
  const { session, review, reviewSession, closeReview } = room
  if (!session || !review || !closeReview || !reviewSession) return null
  const { intent, phase } = review
  const latest = session.reports.at(-1)
  const current = latest?.transcriptVersion === session.transcriptVersion
  const assess = () => void reviewSession('assess')
  const history = () => void reviewSession('history')
  if (
    phase === 'ready' &&
    intent === 'finish' &&
    latest &&
    current &&
    session.status === 'draft'
  ) {
    return (
      <FinishDialog
        session={session}
        report={latest}
        close={closeReview}
        onBack={onBack}
        history={history}
      />
    )
  }
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) closeReview()
      }}
    >
      {phase === 'loading' ? (
        <DialogContent>
          <DialogTitle>
            {intent === 'assess' ? '正在准备评估报告' : '正在读取复述记录'}
          </DialogTitle>
          <p role="status">正在核对最新转写，请稍候…</p>
        </DialogContent>
      ) : phase === 'failed' ? (
        <DialogContent>
          <DialogTitle>
            {intent === 'assess' ? '评估未完成' : '无法读取最新报告'}
          </DialogTitle>
          <p role="alert">
            已保留确认的转写和此前的报告。{failureMessages[review.failure]}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={closeReview}>
              返回复述
            </Button>
            {(review.failure === 'conflict' || review.failure === 'busy') && (
              <Button
                onClick={() => {
                  closeReview()
                  void room.reload?.()
                }}
              >
                重新加载
              </Button>
            )}
            {review.failure === 'retry' && room.phase !== 'error' && (
              <Button onClick={() => void reviewSession(intent)}>
                {intent === 'assess' ? '重新评估' : '重试'}
              </Button>
            )}
          </div>
        </DialogContent>
      ) : intent === 'finish' || !latest ? (
        <DialogContent>
          <DialogTitle>还有内容未评估</DialogTitle>
          <p>请先评估所有转写和修改，再结束本次复述。此前的报告会保留。</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={closeReview}>
              返回复述
            </Button>
            <Button
              disabled={!session.segments.some(s => s.text.trim())}
              onClick={assess}
            >
              评估并查看报告
            </Button>
          </div>
        </DialogContent>
      ) : (
        <Rounds
          session={session}
          close={closeReview}
          onAssess={assess}
          onFinish={() => void reviewSession('finish')}
          onContinue={() => {
            closeReview()
            void room.start?.('new')
          }}
        />
      )}
    </Dialog>
  )
}

function Rounds({
  session,
  close,
  onAssess,
  onFinish,
  onContinue,
}: {
  session: SessionView
  close: () => void
  onAssess: () => void
  onFinish: () => void
  onContinue: () => void
}) {
  const { reports, transcriptVersion } = session
  const [index, setIndex] = useState(reports.length - 1)
  const report = reports[index]!
  const current = reports.at(-1)?.transcriptVersion === transcriptVersion
  const old = !current || index !== reports.length - 1
  return (
    <DialogContent className="max-h-[90dvh] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-[min(870px,calc(100%-3rem))]">
      <DialogTitle className="border-b py-3.5 pr-12 pl-6 leading-normal">
        评估报告 · 第 {report.round} 轮{old && '（此前评估）'}
      </DialogTitle>
      <div className="min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-6">
        {reports.length > 1 && (
          <select
            aria-label="查看历轮报告"
            className="mb-4 max-w-full rounded-lg border bg-background px-3 py-2"
            value={report.id}
            onChange={event => setIndex(event.target.selectedIndex)}
          >
            {reports.map(r => (
              <option key={r.id} value={r.id}>
                第 {r.round} 轮 · {r.mastered} / {r.total} 项已掌握
              </option>
            ))}
          </select>
        )}
        <ReportView report={report} previous={reports[index - 1]} />
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t px-5 py-3.5">
        {session.status === 'finished' ? (
          <Button onClick={close}>返回</Button>
        ) : old ? (
          <>
            <Button variant="outline" onClick={close}>
              返回复述
            </Button>
            <Button
              onClick={current ? () => setIndex(reports.length - 1) : onAssess}
            >
              {current ? '查看最新评估' : '重新评估'}
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" onClick={onFinish}>
              结束复述
            </Button>
            <Button onClick={onContinue}>
              <Mic />
              继续复述
            </Button>
          </>
        )}
      </div>
    </DialogContent>
  )
}
