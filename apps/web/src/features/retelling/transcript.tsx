import { Spinner } from '@/components/ui/feedback'
import { useLayoutEffect, useRef, useState } from 'react'
import {
  Captions,
  ChevronDown,
  ChevronUp,
  EyeOff,
  SquarePen,
} from 'lucide-react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { useRetelling } from './use-retelling'

type Room = ReturnType<typeof useRetelling>
export function Transcript({
  room,
  expanded,
  onExpand,
  editing,
  onEditingChange,
}: {
  room: Room
  expanded: boolean
  onExpand: (value: boolean) => void
  editing: boolean
  onEditingChange: (value: boolean) => void
}) {
  const { session, phase, partial, segment, saving } = room
  const [hidden, setHidden] = useState(false)
  const [follow, setFollow] = useState(true)
  const scroll = useRef<HTMLDivElement>(null)
  const segments = session?.segments
  useLayoutEffect(() => {
    const el = scroll.current
    if (el && (!expanded || follow)) el.scrollTop = el.scrollHeight
  }, [segments, partial, expanded, hidden, follow])
  const evidence = room.evidence
  const diagnostics = evidence?.diagnostics
  useLayoutEffect(() => {
    if (!diagnostics) return
    const show = () => {
      const mounted = !!segments && document.visibilityState === 'visible'
      diagnostics.observeDisplay(!hidden, mounted)
      const el = scroll.current
      if (hidden || !mounted || !el) return
      const confirmed =
        evidence.confirmedVersion === session?.transcriptVersion &&
        evidence.confirmedVersion !== undefined
      const expected =
        partial.trim() ||
        (confirmed ? segments[segment - 1]?.text.trim() : undefined)
      if (expected && el.textContent?.includes(expected)) diagnostics.rendered()
    }
    show()
    document.addEventListener('visibilitychange', show)
    return () => document.removeEventListener('visibilitychange', show)
  }, [
    diagnostics,
    evidence,
    hidden,
    segments,
    partial,
    segment,
    expanded,
    session?.transcriptVersion,
  ])
  useLayoutEffect(
    () => () => diagnostics?.observeDisplay(false, false),
    [diagnostics],
  )
  if (!segments) return null
  if (hidden)
    return (
      <button
        className="mx-auto mb-4 flex items-center gap-2 text-meta text-muted-foreground"
        onClick={() => setHidden(false)}
      >
        <Captions className="size-4" />
        显示字幕
      </button>
    )
  const canEdit =
    session.status === 'draft' &&
    segments.length > 0 &&
    (phase === 'paused' || phase === 'segmented')
  const support = room.mode !== 'closed'
  const tail = (
    <span
      className={cn(
        'text-primary',
        phase === 'recording' && 'border-r-2 border-primary pr-0.5',
      )}
    >
      {partial}
    </span>
  )
  return (
    <section
      aria-label="讲解字幕"
      className={cn(
        'relative mx-auto mb-4 flex w-[calc(100%-2rem)] flex-col rounded-2xl border bg-background/85 px-5 pt-3 pb-4 text-muted-foreground shadow-xs sm:w-[calc(100%-4rem)]',
        support ? 'max-w-[1390px]' : 'max-w-[790px]',
        expanded && (support ? 'h-[min(28vh,225px)]' : 'h-[min(32vh,310px)]'),
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-caption [&_svg]:size-3.5 [&_button]:flex [&_button]:items-center [&_button]:gap-1.5 [&_button:hover]:text-primary">
        <div className="flex items-center gap-2">
          <Captions />
          {expanded ? '全部转写' : '实时字幕'} · 第 {segment} 段
        </div>
        <div className="flex gap-3.5">
          {canEdit && (
            <button
              disabled={saving || room.assessing}
              className="text-primary disabled:opacity-50"
              onClick={() => onEditingChange(true)}
            >
              <SquarePen />
              修正转写
            </button>
          )}
          <button
            onClick={() => {
              setFollow(true)
              onExpand(!expanded)
            }}
          >
            {expanded ? (
              <>
                <ChevronDown />
                收起
              </>
            ) : (
              <>
                <ChevronUp />
                完整转写
              </>
            )}
          </button>
          <button
            onClick={() => {
              onExpand(false)
              setHidden(true)
            }}
          >
            <EyeOff />
            隐藏
          </button>
        </div>
      </div>
      {expanded ? (
        <div
          ref={scroll}
          aria-label="完整转写"
          tabIndex={0}
          className="mt-2 overflow-auto overscroll-contain leading-7 whitespace-pre-wrap wrap-anywhere text-foreground [scrollbar-width:thin]"
          onScroll={event => {
            const el = event.currentTarget
            setFollow(el.scrollHeight - el.clientHeight - el.scrollTop < 35)
          }}
        >
          {segments.map((item, index) => (
            <p
              key={item.id}
              className="grid grid-cols-[4rem_1fr] border-t py-2"
            >
              <small className="text-muted-foreground">第 {index + 1} 段</small>
              <span>
                {item.text}
                {segment === index + 1 && tail}
              </span>
            </p>
          ))}
          {segment > segments.length && tail}
        </div>
      ) : (
        <div
          ref={scroll}
          className="mt-2 h-[3.5em] overflow-hidden leading-[1.75] whitespace-pre-wrap wrap-anywhere"
        >
          {segments[segment - 1]?.text}
          {tail}
        </div>
      )}
      {expanded && !follow && (
        <Button
          className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full shadow-md"
          variant="outline"
          size="sm"
          onClick={() => setFollow(true)}
        >
          回到最新
        </Button>
      )}
      {editing && <Editor room={room} close={() => onEditingChange(false)} />}
    </section>
  )
}

function Editor({ room, close }: { room: Room; close: () => void }) {
  const [edits, setEdits] = useState(() =>
    room.session!.segments.map(s => ({ segmentId: s.id, text: s.text })),
  )
  const empty = edits.some(s => !s.text.trim())
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !room.saving) close()
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-auto sm:max-w-xl"
        showCloseButton={!room.saving}
      >
        <DialogTitle>修正转写</DialogTitle>
        <p>评估以保存后的文字为准。修改后需要重新评估。</p>
        {edits.map((s, index) => (
          <label key={s.segmentId}>
            第 {index + 1} 段
            <textarea
              aria-label={`第 ${index + 1} 段转写`}
              disabled={room.saving}
              rows={4}
              value={s.text}
              className="mt-2 block w-full rounded-lg border bg-background p-3"
              onChange={event =>
                setEdits(
                  edits.map(item =>
                    item === s ? { ...s, text: event.target.value } : item,
                  ),
                )
              }
            />
          </label>
        ))}
        {empty && <p role="alert">每段需保留转写内容。</p>}
        {room.phase === 'error' && (
          <p
            role="alert"
            className="rounded-lg bg-destructive/10 p-3 text-destructive"
          >
            {room.error} 请先复制修改的内容，关闭后重新加载草稿。
          </p>
        )}
        <div className="flex justify-end gap-3">
          <Button variant="outline" disabled={room.saving} onClick={close}>
            取消
          </Button>
          <Button
            disabled={room.saving || empty || room.phase === 'error'}
            onClick={async () => {
              const changes = edits
                .filter((s, i) => s.text !== room.session!.segments[i]?.text)
                .map(s => ({ ...s, text: s.text.trim() }))
              if (!changes.length || (await room.edit?.(changes))) close()
            }}
          >
            {room.saving ? (
              <>
                <Spinner />
                保存中…
              </>
            ) : (
              '保存修改'
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
