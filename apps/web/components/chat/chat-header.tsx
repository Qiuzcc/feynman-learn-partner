'use client'

import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

export type ChatHeaderProps = {
  title: string
  leading?: ReactNode
  trailing?: ReactNode
  /** 桌面构建下会话栏折叠时，红绿灯会悬在对话区左上角，列头需要让位。 */
  reserveTrafficLights?: boolean
}

export function ChatHeader({
  title,
  leading,
  trailing,
  reserveTrafficLights = false,
}: ChatHeaderProps) {
  return (
    <header
      data-testid="chat-header"
      className={cn(
        'flex h-12 shrink-0 items-center gap-2 border-b pr-2 [-webkit-app-region:drag]',
        reserveTrafficLights ? 'pl-20' : 'pl-2',
      )}
    >
      {leading}
      <div className="flex min-w-0 flex-1 flex-col items-center justify-center leading-tight">
        <span className="max-w-full truncate text-sm font-medium">{title}</span>
        <span className="text-muted-foreground max-w-full truncate text-[11px]">
          内容由大模型生成，请注意甄别
        </span>
      </div>
      {trailing}
    </header>
  )
}
