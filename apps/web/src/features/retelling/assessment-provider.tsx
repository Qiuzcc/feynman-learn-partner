import { ServiceFeedback } from '@/features/auth/service-feedback'
import type { PublicServiceIssue } from '@feynman-learn-partner/contracts'
import { ConversationApiError } from '@/lib/http/request'
import { createContext, useState, type ReactNode } from 'react'
import { CircleAlert, CircleCheck, X } from 'lucide-react'
import type { Report, SessionView } from '@feynman-learn-partner/contracts'
import { Button } from '@/components/ui/button'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import { failureMessages, reviewFailure } from './assessment-errors'

type DocumentSession = Pick<SessionView, 'id' | 'title'>
type Job = DocumentSession &
  (
    | { phase: 'pending' }
    | { phase: 'done'; report: Report; opening?: boolean }
    | { phase: 'failed'; issue?: PublicServiceIssue; message: string }
  )
export const AssessmentContext = createContext<{
  jobs: Job[]
  track: (session: DocumentSession, request: Promise<Report>) => void
  dismiss: (id: string) => void
} | null>(null)

export function AssessmentProvider({
  children,
  onOpen,
}: {
  children: ReactNode
  onOpen: (id: string) => void
}) {
  const { signal } = useWorkspaceScope()
  const [jobs, setJobs] = useState<Job[]>([])
  function track({ id, title }: DocumentSession, request: Promise<Report>) {
    const pending: Job = { id, title, phase: 'pending' }
    setJobs(list => [pending, ...list.filter(j => j.id !== id)])
    function complete(job: Job) {
      if (!signal.aborted)
        setJobs(list => list.map(j => (j === pending ? job : j)))
    }
    void request.then(
      report => complete({ id, title, phase: 'done', report }),
      error =>
        complete({
          id,
          title,
          phase: 'failed',
          issue:
            error instanceof ConversationApiError ? error.issue : undefined,
          message: failureMessages[reviewFailure(error)],
        }),
    )
  }
  function dismiss(id: string) {
    setJobs(list => list.filter(j => j.id !== id))
  }
  function open(job: Job) {
    if (job.phase === 'done')
      setJobs(list =>
        list.map(j => (j === job ? { ...job, opening: true } : j)),
      )
    else dismiss(job.id)
    onOpen(job.id)
  }
  return (
    <AssessmentContext.Provider value={{ jobs, track, dismiss }}>
      {children}
      <div
        aria-live="polite"
        className="fixed top-12 right-0 z-40 grid max-h-[60dvh] w-[min(25rem,100vw)] gap-3 overflow-y-auto p-4 empty:hidden"
      >
        {jobs.map(
          job =>
            job.phase !== 'pending' && (
              <div
                key={job.id}
                role={job.phase === 'done' ? 'status' : 'alert'}
                className="flex items-start gap-1 rounded-xl border bg-popover p-2 text-popover-foreground shadow-lg"
              >
                <button
                  type="button"
                  onClick={() => open(job)}
                  className="flex min-w-0 flex-1 gap-3 rounded-lg p-2 text-left hover:bg-muted"
                >
                  {job.phase === 'done' ? (
                    <CircleCheck className="mt-0.5 size-5 shrink-0 text-teal-600" />
                  ) : (
                    <CircleAlert className="mt-0.5 size-5 shrink-0 text-destructive" />
                  )}
                  <span className="grid min-w-0 gap-1">
                    <strong className="font-semibold">
                      {job.phase === 'done'
                        ? `第 ${job.report.round} 轮评估已完成`
                        : '复述评估未完成'}
                    </strong>
                    <span className="truncate text-meta text-muted-foreground">
                      {job.title}
                    </span>
                    {job.phase === 'failed' && !job.issue && (
                      <span className="text-meta text-muted-foreground">
                        {job.message}
                      </span>
                    )}
                    <span className="mt-1 text-meta font-medium text-primary">
                      {job.phase === 'done' ? '查看报告' : '返回复述'}
                    </span>
                  </span>
                </button>
                {job.phase === 'failed' && job.issue && (
                  <ServiceFeedback issue={job.issue} />
                )}
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="关闭评估通知"
                  onClick={() => dismiss(job.id)}
                >
                  <X />
                </Button>
              </div>
            ),
        )}
      </div>
    </AssessmentContext.Provider>
  )
}
