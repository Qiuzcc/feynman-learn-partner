import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

const DEFAULT_SUBTITLE = '内容由大模型生成，请注意甄别'

export type PageHeaderProps = {
  title: string
  /** 副标题；默认是免责小字，传空串则不渲染（知识库 / 设置这类页面用）。 */
  subtitle?: string
  leading?: ReactNode
  trailing?: ReactNode
  /** 桌面构建下会话栏折叠时，红绿灯会悬在对话区左上角，列头需要让位。 */
  reserveTrafficLights?: boolean
}

export function PageHeader({
  title,
  subtitle = DEFAULT_SUBTITLE,
  leading,
  trailing,
  reserveTrafficLights = false,
}: PageHeaderProps) {
  return (
    <header
      data-testid="page-header"
      className={cn(
        'flex h-[60px] shrink-0 items-center gap-2 border-b pr-2 [-webkit-app-region:drag]',
        reserveTrafficLights ? 'pl-20' : 'pl-2',
      )}
    >
      {leading}
      <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 leading-tight">
        <span className="max-w-full truncate text-title font-semibold">
          {title}
        </span>
        {subtitle ? (
          <span className="text-muted-foreground max-w-full truncate text-caption">
            {subtitle}
          </span>
        ) : null}
      </div>
      {trailing}
    </header>
  )
}
