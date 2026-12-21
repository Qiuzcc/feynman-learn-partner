import { ScrollableContent } from './scrollable-content'
import { useAuiState } from '@assistant-ui/react'
import { ChevronDown, Lightbulb } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { ProcessStep } from './chain-of-thought.aui'
import type { ThreadGroupPart } from './thread-components-context'

const PREVIEW_LINES = 3

export function ReasoningTextPreview({
  text,
  streaming = false,
}: {
  text: string
  streaming?: boolean
}) {
  const id = useId()
  const content = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [long, setLong] = useState(false)
  const restore = useRef<HTMLButtonElement | null>(null)

  useLayoutEffect(() => {
    const node = content.current!
    function measure() {
      const height = parseFloat(getComputedStyle(node).lineHeight)
      setLong(node.scrollHeight > Math.ceil(height * PREVIEW_LINES))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [text])
  useLayoutEffect(() => {
    if (!expanded && restore.current) {
      restore.current.scrollIntoView({ block: 'nearest' })
      restore.current = null
    }
  }, [expanded])
  return (
    <>
      <ScrollableContent
        label="思考内容"
        enabled={expanded}
        follow={streaming}
        className="max-h-[min(280px,35dvh)]"
      >
        <div
          ref={content}
          id={id}
          className={cn(
            'whitespace-pre-wrap wrap-anywhere',
            !expanded && 'line-clamp-3',
          )}
        >
          {text}
        </div>
      </ScrollableContent>
      {long && (
        <button
          type="button"
          className="flex items-center gap-1 py-1 text-meta text-primary/85 hover:text-primary hover:underline focus-visible:text-primary"
          aria-controls={id}
          aria-expanded={expanded}
          onClick={event => {
            if (expanded) restore.current = event.currentTarget
            setExpanded(!expanded)
          }}
        >
          {expanded
            ? '收起思考'
            : '展开全文 · ' + Array.from(text).length + ' 字'}
          <ChevronDown
            aria-hidden
            className={cn('size-3.5', expanded && 'rotate-180')}
          />
        </button>
      )}
    </>
  )
}
export function ReasoningStep({ group }: { group: ThreadGroupPart }) {
  const streaming = useAuiState(s =>
    group.indices.some(i => s.message.parts[i]?.status.type === 'running'),
  )
  const text = useAuiState(s =>
    group.indices
      .map(i => {
        const part = s.message.parts[i]
        return part?.type === 'reasoning' ? part.text : ''
      })
      .join(''),
  )
  return (
    <ProcessStep icon={Lightbulb}>
      <ReasoningTextPreview text={text} streaming={streaming} />
    </ProcessStep>
  )
}
