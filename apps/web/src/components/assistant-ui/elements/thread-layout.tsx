import { createContext, useState, type ComponentProps } from 'react'
import { ScrollViewport } from '@/components/ui/scroll-viewport'

type FrameProps = ComponentProps<'div'>

export function ThreadFrame(props: FrameProps) {
  return (
    <div
      {...props}
      className="aui-root aui-thread-root bg-background @container relative flex h-full flex-col"
    />
  )
}

export function ThreadViewport(props: FrameProps) {
  return (
    <ScrollViewport
      {...props}
      data-slot="aui_thread-viewport"
      className="relative flex flex-1 flex-col overflow-x-auto scroll-smooth"
    />
  )
}

export function ThreadContent({
  centered,
  ...props
}: FrameProps & { centered: boolean }) {
  return (
    <div
      {...props}
      data-slot="aui_thread-content"
      className={`mx-auto flex w-full flex-1 flex-col px-4 pt-4${centered ? ' justify-center' : ''}`}
    />
  )
}

export const HasTextBeforeComposition = createContext<boolean | null>(null)

export function ThreadFooter({
  docked,
  ...props
}: FrameProps & { docked?: boolean }) {
  const [hadText, setHadText] = useState<boolean | null>(null)
  return (
    <div
      {...props}
      onCompositionStartCapture={event => {
        // 输入法会把候选文字写进 textarea，选字期间沿用开始时的可见性。
        if (!docked && event.target instanceof HTMLTextAreaElement) {
          setHadText(!!event.target.value.trim())
        }
      }}
      onCompositionEndCapture={() => setHadText(null)}
      onBlurCapture={() => setHadText(null)}
      data-slot="aui_thread-viewport-footer"
      data-welcome={!docked || undefined}
      className={`aui-thread-viewport-footer bg-background flex shrink-0 flex-col gap-4 overflow-visible pb-4 md:pb-6${docked ? ' sticky bottom-0 mt-auto rounded-t-(--composer-radius)' : ''}`}
    >
      <HasTextBeforeComposition.Provider value={hadText}>
        {props.children}
      </HasTextBeforeComposition.Provider>
    </div>
  )
}
