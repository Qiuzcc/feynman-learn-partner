import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function ChatContent({
  centered,
  children,
}: {
  centered: boolean
  children: ReactNode
}) {
  return (
    <div
      data-slot="aui_thread-content"
      className={cn(
        'mx-auto flex w-full flex-1 flex-col px-4 pt-4',
        centered && 'justify-center',
      )}
    >
      {children}
    </div>
  )
}

export function ChatFooter({ children }: { children: ReactNode }) {
  return (
    <div
      data-slot="aui_thread-viewport-footer"
      style={{ paddingRight: 'var(--thread-scrollbar-width, 0px)' }}
      className="aui-thread-viewport-footer bg-background relative flex shrink-0 flex-col overflow-visible pb-4 md:pb-6"
    >
      <div
        data-slot="aui_thread-footer-content"
        className="mx-auto flex w-full flex-col gap-4 px-4"
      >
        {children}
      </div>
    </div>
  )
}
