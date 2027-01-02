import {
  LoadError,
  DelayedLoading,
  LoadingState,
  Spinner,
} from '@/components/ui/feedback'
import { ServiceFeedback } from '@/features/auth/service-feedback'
import { useOptionalWorkspaceScope } from '@/components/workspace/workspace-scope'
import { downloadMarkdown } from '@/lib/download-markdown'
import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  BookOpen,
  CircleCheck,
  ClipboardCheck,
  List,
  Mic,
  Pause,
  Play,
  Plus,
  ScanLine,
  Square,
} from 'lucide-react'
import { Streamdown } from 'streamdown'
import type { AccessMode } from '@feynman-learn-partner/contracts'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useDesktopTrafficLightInset } from '@/components/workspace/use-desktop-traffic-light-inset'
import { cn } from '@/lib/utils'
import { loadReadiness, useRetellingQuery } from './api'
import { AssessmentDialog } from './assessment-dialog'
import { ListeningMascot } from '@/components/mascots/listening-mascot'
import { Transcript } from './transcript'
import type { useRetelling } from './use-retelling'

type Room = ReturnType<typeof useRetelling>
const modes = [
  ['closed', '完全脱稿', ScanLine],
  ['outline', '大纲提示', List],
  ['reference', '自由查阅', BookOpen],
] as const
const labels = {
  idle: '准备录音',
  recording: '录音中',
  paused: '已暂停',
  segmented: '本段已结束',
  connecting: '连接中…',
  draining: '保存中…',
  error: '已停止',
}

function headingsOnly() {
  return (tree: { children: { type: string }[] }) => {
    tree.children = tree.children.filter(node => node.type === 'heading')
  }
}
const Reference = memo(function Reference({
  mode,
  title,
  markdown,
}: {
  mode: AccessMode
  title: string
  markdown: string
}) {
  const position = useRef(0)
  if (mode === 'closed') return null
  const outline = mode === 'outline'
  return (
    <section
      key={mode}
      aria-label="参考文档"
      ref={node => {
        if (node && !outline) {
          node.scrollTop = position.current
          return () => {
            position.current = node.scrollTop
          }
        }
      }}
      className="w-3/5 overflow-auto overscroll-contain border-r pt-1 pr-[3vw] pb-3 wrap-anywhere [scrollbar-width:thin] sm:pl-3.5"
    >
      <div className="flex items-center gap-1.5 text-meta text-muted-foreground">
        {outline ? (
          <>
            <List className="size-4" />
            讲解大纲
          </>
        ) : (
          <>
            <BookOpen className="size-4" />
            文档原文
          </>
        )}
      </div>
      <h2 className="mt-1 mb-4 text-title font-semibold">{title}</h2>
      <Streamdown
        mode="static"
        skipHtml
        rehypePlugins={[]}
        remarkPlugins={outline ? [headingsOnly] : undefined}
        components={{
          a: ({ children }) => <span>{children}</span>,
          img: ({ alt }) => <span>{alt}</span>,
        }}
        controls={false}
        className={cn(
          'space-y-4 leading-[1.9] [&_strong]:text-primary',
          outline &&
            '[counter-reset:chapter] empty:before:content-["文档没有章节标题"] [&>*]:flex [&>*]:gap-4 [&>*]:py-3 [&>*]:text-title [&>*]:font-medium [&>*]:[counter-increment:chapter] [&>*]:before:text-meta [&>*]:before:text-muted-foreground [&>*]:before:content-[counter(chapter,decimal-leading-zero)]',
        )}
      >
        {markdown}
      </Streamdown>
    </section>
  )
})

function Clock({ elapsed, startedAt }: Pick<Room, 'elapsed' | 'startedAt'>) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (startedAt === undefined) return
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [startedAt])
  const seconds = Math.floor(
    (elapsed + Math.max(0, now - (startedAt ?? now))) / 1000,
  )
  return (
    <strong className="text-title tracking-wide tabular-nums">
      {[Math.floor(seconds / 60), seconds % 60]
        .map(n => String(n).padStart(2, '0'))
        .join(':')}
    </strong>
  )
}

const Wave = memo(function Wave({ live }: { live: boolean }) {
  return (
    <div
      aria-hidden="true"
      className="flex h-12 min-w-0 flex-1 items-center justify-center gap-[3px] overflow-hidden mask-[linear-gradient(90deg,transparent,#000_9%,#000_91%,transparent)]"
    >
      {Array.from({ length: 200 }, (_, i) => (
        <i
          key={i}
          className={cn(
            'w-0.5 shrink-0 rounded-full bg-muted-foreground/50',
            live && 'bg-blue-500 motion-safe:animate-pulse',
          )}
          style={{
            height:
              2 +
              Math.pow(Math.sin(i * 2.17) * Math.cos(i * 0.27), 2) *
                (live ? 36 : 7),
            animationDelay: -(i % 14) * 0.12 + 's',
          }}
        />
      ))}
    </div>
  )
})

function Dock({ room, children }: { room: Room; children?: ReactNode }) {
  const { phase, saving } = room
  const live = phase === 'recording'
  const next =
    phase === 'segmented' ||
    (phase === 'paused' &&
      !!room.session?.reports.length &&
      room.session.reports.at(-1)?.transcriptVersion ===
        room.session.transcriptVersion)
  const canStart =
    ['idle', 'paused', 'segmented'].includes(phase) &&
    !saving &&
    !room.assessing
  const Icon = next ? Plus : Play
  return (
    <footer className="border-t bg-background">
      <div className="mx-auto flex min-h-20 max-w-[1470px] flex-wrap items-center justify-between gap-3 px-[4vw] py-3 sm:gap-6 sm:py-4 [@media(min-height:721px)]:min-h-[100px]">
        <div className="flex items-center gap-3">
          <span
            className={cn(
              'grid size-[42px] place-items-center rounded-full',
              live
                ? 'bg-rose-500/10 text-rose-500'
                : 'bg-primary-soft text-primary',
            )}
          >
            {live ? (
              <Mic className="size-[22px]" />
            ) : (
              <Pause className="size-5" />
            )}
          </span>
          <div>
            <div
              className={cn(
                'flex items-center gap-1.5 text-caption text-muted-foreground',
                live && 'text-rose-600 dark:text-rose-400',
              )}
            >
              <i className="size-1.5 rounded-full bg-current" />
              {labels[phase]}
            </div>
            <Clock elapsed={room.elapsed} startedAt={room.startedAt} />
          </div>
        </div>
        <Wave live={live} />
        <div className="flex flex-wrap gap-2 max-sm:justify-end sm:gap-2.5 sm:[&_button]:h-11 sm:[&_button]:px-4">
          {live ? (
            <>
              <Button variant="outline" onClick={room.pause}>
                <Pause />
                暂停
              </Button>
              <Button variant="outline" onClick={room.endSegment}>
                <Square />
                结束本段
              </Button>
            </>
          ) : (
            <>
              <Button
                variant={room.session?.segments.length ? 'outline' : 'default'}
                disabled={!canStart}
                onClick={() => void room.start?.(next ? 'new' : 'resume')}
              >
                <Icon />
                {next
                  ? '录制下一段'
                  : phase === 'idle'
                    ? '开始录音'
                    : '继续录音'}
              </Button>
              {!next &&
                phase === 'paused' &&
                room.session?.segments.length !== 0 && (
                  <Button
                    variant="outline"
                    disabled={!canStart}
                    onClick={() => void room.start?.('new')}
                  >
                    <Plus />
                    录制下一段
                  </Button>
                )}
            </>
          )}
          {children}
        </div>
      </div>
    </footer>
  )
}

export function RoomPage({ room, onBack }: { room: Room; onBack: () => void }) {
  const scope = useOptionalWorkspaceScope()
  const [downloadFailed, setDownloadFailed] = useState(false)
  const { session, phase, mode = 'closed', error } = room
  const { data } = useRetellingQuery(loadReadiness)
  const inset = useDesktopTrafficLightInset(true)
  const [expanded, setExpanded] = useState(false)
  const [editing, setEditing] = useState(false)
  const [exiting, setExiting] = useState(false)
  const live = phase === 'recording'
  const busy = phase === 'draining' || phase === 'connecting'
  const support = mode !== 'closed'
  const finished = session?.status === 'finished'
  const last = session?.reports.at(-1)
  const current = last && last.transcriptVersion === session?.transcriptVersion
  const followUp = !finished && last?.followUpQuestions.length ? last : null
  const blocked =
    editing ||
    busy ||
    room.saving ||
    room.assessing ||
    phase === 'error' ||
    !!room.review
  const empty =
    !room.partial.trim() && !session?.segments.some(s => s.text.trim())
  const round =
    (session?.reports.length ?? 0) +
    (last && last.transcriptVersion === session?.transcriptVersion ? 0 : 1)
  async function leave() {
    if (!session || finished || phase === 'error') {
      onBack()
      return
    }
    try {
      await room.drain()
      setExiting(true)
    } catch {
      /* 房间显示中断和恢复提示 */
    }
  }
  return (
    <div className="flex h-dvh min-h-0 min-w-0 flex-col bg-[radial-gradient(ellipse_55%_58%_at_50%_39%,#eaf2ff70,transparent),linear-gradient(180deg,#fff_10%,#f6f9ff_57%,#fff_97%)] dark:bg-[radial-gradient(ellipse_at_center,#1e2a39,transparent)]">
      <header
        className={cn(
          'flex h-[62px] shrink-0 items-center gap-1.5 border-b bg-background pr-2 [-webkit-app-region:drag] sm:gap-3.5 sm:pr-6 [&_button]:[-webkit-app-region:no-drag]',
          inset ? 'pl-20' : 'pl-2 sm:pl-6',
        )}
      >
        <Button
          variant="ghost"
          size="icon"
          aria-label="保存并返回"
          title="保存草稿并返回"
          onClick={leave}
        >
          <ArrowLeft />
        </Button>
        <i className="h-4 rotate-[19deg] border-l" />
        <h1 className="min-w-0 flex-1 truncate text-title font-semibold">
          {session?.title ?? '费曼复述'}
        </h1>
        {last && (
          <Button
            variant="ghost"
            disabled={blocked}
            onClick={() => void room.reviewSession?.('history')}
          >
            历轮报告
          </Button>
        )}
        {session && !finished && (
          <Button
            variant="outline"
            disabled={blocked}
            onClick={() => void room.reviewSession?.('finish')}
          >
            结束复述
          </Button>
        )}
      </header>
      {room.issue && <ServiceFeedback issue={room.issue} />}
      {scope?.kind === 'anonymous' &&
      session?.segments.length &&
      phase !== 'recording' ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            if (scope.signal.aborted) return
            try {
              downloadMarkdown({
                title: session.title + '-复述转写',
                content: session.segments.map(s => s.text).join('\n\n'),
              })
              setDownloadFailed(false)
            } catch {
              setDownloadFailed(true)
            }
          }}
        >
          导出转写
        </Button>
      ) : null}
      {downloadFailed && <p role="alert">导出失败，请重试</p>}
      {!session ? (
        error ? (
          <LoadError
            title="复述草稿加载失败"
            detail={error}
            retry={() => void room.reload?.()}
            action="重新加载"
          />
        ) : (
          <DelayedLoading>
            <LoadingState>正在读取复述草稿…</LoadingState>
          </DelayedLoading>
        )
      ) : (
        <>
          <nav
            aria-label="讲解设置"
            className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4 sm:px-[30px]"
          >
            <div
              role="group"
              aria-label="查阅方式"
              className="flex gap-[3px] rounded-[10px] border bg-slate-100 p-[3px] dark:bg-muted"
            >
              {modes.map(([value, label, Icon]) => (
                <button
                  key={value}
                  aria-pressed={mode === value}
                  disabled={
                    busy || phase === 'error' || (live && Boolean(error))
                  }
                  className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-meta text-muted-foreground hover:text-primary aria-pressed:bg-background aria-pressed:font-semibold aria-pressed:text-primary aria-pressed:shadow-sm sm:px-3"
                  onClick={() => room.setMode?.(value)}
                >
                  <Icon className="hidden size-4 sm:block" />
                  {label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5 text-meta text-muted-foreground">
              {data?.provider && <span>{data.provider} · </span>}
              {finished ? (
                '复述已结束'
              ) : error || room.noInput ? (
                ''
              ) : room.assessing ? (
                <span role="status">正在后台评估，可离开此页面</span>
              ) : busy || room.saving ? (
                <>
                  <Spinner />
                  处理中…
                </>
              ) : room.partial ? (
                '字幕待确认'
              ) : live && !session.segments.length ? (
                '正在转写…'
              ) : (
                <>
                  <CircleCheck className="size-3.5 text-teal-600" />
                  {last && !current
                    ? '转写已更新，请重新评估'
                    : live
                      ? '已保存确认的转写'
                      : '草稿已保存'}
                </>
              )}
            </div>
          </nav>
          <main
            className={cn(
              'mx-auto flex min-h-0 w-full max-w-[1500px] flex-1 px-4 sm:px-8',
              support && 'my-5',
            )}
          >
            <Reference
              mode={mode}
              title={session.title}
              markdown={session.markdown}
            />
            <section
              aria-label="AI 搭档"
              className={cn(
                'flex min-w-0 flex-1 flex-col items-center justify-center-safe overflow-auto py-2 text-center [scrollbar-width:thin]',
                support && 'pl-4',
              )}
            >
              <div
                aria-hidden="true"
                className={cn(
                  'relative isolate grid shrink-0 place-items-center rounded-full border border-teal-300/30 bg-teal-200/10 shadow-[0_0_60px_#5eead433] before:absolute before:-inset-[11%] before:rounded-full before:border before:border-teal-300/20',
                  expanded || followUp
                    ? 'my-3 size-[clamp(60px,10vh,110px)]'
                    : support
                      ? 'my-4 size-[clamp(74px,14vh,140px)]'
                      : 'my-3 size-[clamp(104px,21vh,220px)]',
                )}
              >
                <ListeningMascot className="w-[93%] drop-shadow-[0_12px_10px_#149d8826]" />
              </div>
              {!editing && (error || room.noInput) ? (
                <div
                  role="alert"
                  ref={node => {
                    if (node && error) room.errorEvidence?.errorMounted()
                  }}
                  className="mt-3 max-w-md shrink-0 px-3"
                >
                  <h2 className="text-title font-semibold">
                    {phase === 'error'
                      ? '请重新加载草稿'
                      : room.noInput && !error
                        ? '未检测到麦克风输入'
                        : '录音遇到问题'}
                  </h2>
                  <p className="mt-2 text-body text-muted-foreground">
                    {error ??
                      '请检查静音开关和系统输入设备，确认有声音后补讲。'}
                  </p>
                  {phase === 'error' && (
                    <Button
                      className="mt-3"
                      onClick={() => void room.reload?.()}
                    >
                      重新加载
                    </Button>
                  )}
                </div>
              ) : followUp ? (
                <div
                  key={followUp.id}
                  className="mt-2 w-full max-w-[42rem] shrink-0"
                >
                  <h2 className="text-meta font-semibold text-teal-700 dark:text-teal-300">
                    上轮追问 · 第 {followUp.round} 轮
                  </h2>
                  <ol className="mt-3 list-decimal space-y-3 pr-2 pl-7 text-left text-body leading-[1.8] wrap-anywhere whitespace-pre-wrap text-[#253555] marker:font-medium marker:text-teal-600 dark:text-foreground dark:marker:text-teal-300">
                    {followUp.followUpQuestions.map((question, i) => (
                      <li key={i} className="pl-1">
                        {question}
                      </li>
                    ))}
                  </ol>
                </div>
              ) : (
                <>
                  <div className="mt-1 text-meta font-semibold tracking-wide text-teal-600 dark:text-teal-300">
                    倾听者 · 第 {round} 轮
                  </div>
                  <h2
                    className={cn(
                      'mt-2 max-w-[min(100%,24em)] font-semibold tracking-wide text-balance wrap-anywhere text-[#192849] dark:text-foreground',
                      support || expanded
                        ? 'text-title'
                        : 'retelling-prompt text-title',
                    )}
                  >
                    {finished
                      ? '这次复述已结束。'
                      : live
                        ? '我在听，按你的节奏慢慢讲。'
                        : phase === 'idle'
                          ? '准备好就开始讲吧。'
                          : phase === 'segmented'
                            ? '这一段讲完了。'
                            : busy
                              ? labels[phase]
                              : '休息一下，准备好再继续。'}
                  </h2>
                </>
              )}
              {live && !last && !error && !room.noInput && (
                <p className="mt-3 text-meta text-muted-foreground">
                  提交评估后，我会给你反馈和追问。
                </p>
              )}
            </section>
          </main>
          <Transcript
            room={room}
            expanded={expanded}
            onExpand={setExpanded}
            editing={editing}
            onEditingChange={setEditing}
          />
          {!finished && (
            <Dock room={room}>
              <Button
                disabled={empty || blocked}
                onClick={() => void room.reviewSession?.('assess')}
              >
                <ClipboardCheck />
                {room.assessing
                  ? '后台评估中'
                  : current && !live
                    ? '查看评估'
                    : '提交评估'}
              </Button>
            </Dock>
          )}
          {room.review && <AssessmentDialog room={room} onBack={onBack} />}
          {exiting && (
            <Dialog open onOpenChange={setExiting}>
              <DialogContent>
                <DialogTitle>保存并返回</DialogTitle>
                <p>
                  草稿已保留 {session.segments.length} 段转写和{' '}
                  {session.reports.length} 轮报告。下次可以从文档列表继续。
                </p>
                <p className="text-muted-foreground">
                  仅保留已确认的文字，未识别的语音需要重新讲解。
                </p>
                <div className="flex justify-end gap-2">
                  <Button variant="outline" onClick={() => setExiting(false)}>
                    留在这里
                  </Button>
                  <Button onClick={onBack}>保存并返回</Button>
                </div>
              </DialogContent>
            </Dialog>
          )}
        </>
      )}
    </div>
  )
}
