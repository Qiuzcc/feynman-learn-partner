import type { LucideIcon } from 'lucide-react'

import { PageHeader } from '@/components/workspace/page-header'
import { PanelToggle } from '@/components/workspace/panel-toggle'
import { IS_DESKTOP } from '@/lib/config'

export type PlaceholderPageProps = {
  sidebarCollapsed: boolean
  onToggleSidebar: () => void
}

/**
 * 知识库 / 设置这类"后续实现"的整页占位：共用列头（保证侧边栏折叠后仍能展开）+ 居中说明。
 */
export function Placeholder({
  title,
  description,
  items,
  Icon,
  sidebarCollapsed,
  onToggleSidebar,
}: PlaceholderPageProps & {
  title: string
  description: string
  items: string[]
  Icon: LucideIcon
}) {
  return (
    <div className="flex h-full min-w-0 flex-col">
      <PageHeader
        title={title}
        subtitle=""
        reserveTrafficLights={IS_DESKTOP && sidebarCollapsed}
        leading={
          <PanelToggle
            side="left"
            collapsed={sidebarCollapsed}
            onToggle={onToggleSidebar}
          />
        }
      />
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <span className="bg-muted text-muted-foreground grid size-12 place-items-center rounded-xl border">
          <Icon aria-hidden="true" />
        </span>
        <h2 className="flex items-center gap-2 text-title font-semibold">
          {title}
          <span className="text-muted-foreground rounded-full border border-dashed px-2 py-0.5 text-caption font-normal">
            占位 · 后续实现
          </span>
        </h2>
        <p className="text-muted-foreground max-w-sm text-body leading-relaxed">
          {description}
        </p>
        <ul className="w-full max-w-sm space-y-1.5 text-body">
          {items.map(item => (
            <li
              key={item}
              className="text-muted-foreground flex items-center justify-between gap-3 rounded-md border border-dashed px-3 py-2"
            >
              <span>{item}</span>
              <span>待定</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
