import { Spinner } from '@/components/ui/feedback'
import { ServiceFeedback } from '@/features/auth/service-feedback'
import type { PublicServiceIssue } from '@feynman-learn-partner/contracts'
import { ConversationApiError } from '@/lib/http/request'
import { useEffect, useState, useRef } from 'react'
import { BookOpen, CircleCheck, List, Mic, ScanLine } from 'lucide-react'
import type { AccessMode } from '@feynman-learn-partner/contracts'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import { loadReadiness, retellingApi, useRetellingQuery } from './api'

const modes = [
  {
    mode: 'closed',
    name: '完全脱稿',
    tip: '隐藏原文，尝试凭记忆讲解',
    Icon: ScanLine,
  },
  {
    mode: 'outline',
    name: '大纲提示',
    tip: '只显示章节标题，帮助梳理思路',
    Icon: List,
  },
  {
    mode: 'reference',
    name: '自由查阅',
    tip: '边讲边看原文，随时滚动查阅',
    Icon: BookOpen,
  },
] as const

export function PrepareDialog({
  documentId,
  title,
  onOpen,
  onClose,
}: {
  documentId: string
  title: string
  onOpen: (id: string) => void
  onClose: () => void
}) {
  const scope = useWorkspaceScope()
  const [mode, setMode] = useState<AccessMode>('closed')
  const { data, failed, retry } = useRetellingQuery(loadReadiness)
  const missingServices = [
    !data?.provider && '语音识别',
    !data?.model && '默认模型',
  ].filter(Boolean)
  const guest = scope.kind === 'anonymous'
  const [issue, setIssue] = useState<PublicServiceIssue>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)
  const creating = useRef<AbortController | null>(null)
  useEffect(() => () => creating.current?.abort(), [scope])
  async function start() {
    if (
      (!guest && missingServices.length > 0) ||
      creating.current ||
      scope.signal.aborted
    )
      return
    const controller = new AbortController()
    creating.current = controller
    const signal = AbortSignal.any([scope.signal, controller.signal])
    setPending(true)
    setError(false)
    setIssue(undefined)
    try {
      const session = await retellingApi({ ...scope, signal }).create(
        documentId,
        mode,
      )
      if (!signal.aborted) onOpen(session.id)
    } catch (cause) {
      if (!signal.aborted) {
        if (cause instanceof ConversationApiError && cause.issue)
          setIssue(cause.issue)
        else setError(true)
      }
    } finally {
      if (!signal.aborted) setPending(false)
      creating.current = null
    }
  }
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !pending) onClose()
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto p-6 sm:max-w-lg"
        showCloseButton={!pending}
      >
        <DialogTitle>准备复述</DialogTitle>
        <div>
          <h2 className="text-title font-semibold wrap-anywhere">{title}</h2>
          <p className="mt-1 text-muted-foreground">
            倾听者会安静听你讲，在提交评估后给出反馈和追问。
          </p>
        </div>
        <div className="grid gap-2">
          <h3 className="font-semibold">查阅方式</h3>
          {modes.map(({ mode: value, name, tip, Icon }) => (
            <button
              key={value}
              disabled={pending}
              aria-pressed={mode === value}
              onClick={() => setMode(value)}
              className="flex items-center gap-3 rounded-xl border p-3 text-left hover:bg-accent aria-pressed:border-primary aria-pressed:bg-primary-soft"
            >
              <Icon className="size-5 text-primary" />
              <span className="flex-1">
                <b>{name}</b>
                <span className="mt-1 block text-muted-foreground">{tip}</span>
              </span>
              {mode === value && (
                <CircleCheck className="size-5 text-primary" />
              )}
            </button>
          ))}
          <p className="text-muted-foreground">
            录音中可以切换查阅方式，评估标准相同。
          </p>
        </div>
        {guest ? (
          issue && <ServiceFeedback issue={issue} />
        ) : failed ? (
          <p role="alert">
            无法读取设置。
            <Button variant="link" onClick={retry}>
              重试
            </Button>
          </p>
        ) : !data ? (
          <p
            role="status"
            className="flex items-center gap-2 text-meta text-muted-foreground"
          >
            <Spinner />
            检查设置中…
          </p>
        ) : (
          <div className="grid gap-2">
            {data.provider && <span>语音识别 · {data.provider}</span>}
            {missingServices.length > 0 && (
              <p>
                请先配置{missingServices.join('和')}。
                <a className="text-primary" href="#/settings/ai-services">
                  前往 AI 服务
                </a>
              </p>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            无法创建复述，请重试或刷新概览。
          </p>
        )}
        <Button
          disabled={(!guest && missingServices.length > 0) || pending}
          className="h-10 justify-self-end px-4 text-meta"
          onClick={start}
        >
          {pending ? <Spinner /> : <Mic />}
          {pending ? '创建中…' : '开始复述'}
        </Button>
      </DialogContent>
    </Dialog>
  )
}
