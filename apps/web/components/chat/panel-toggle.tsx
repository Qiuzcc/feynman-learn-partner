'use client'

import { ChevronsLeft, ChevronsRight } from 'lucide-react'

const LABELS = {
  left: { collapse: '收起会话栏', expand: '展开会话栏' },
  right: { collapse: '收起知识文档面板', expand: '展开知识文档面板' },
} as const

export type PanelToggleProps = {
  side: 'left' | 'right'
  collapsed: boolean
  onToggle: () => void
}

export function PanelToggle({ side, collapsed, onToggle }: PanelToggleProps) {
  const labels = LABELS[side]
  const label = collapsed ? labels.expand : labels.collapse

  const Icon =
    side === 'left'
      ? collapsed
        ? ChevronsRight
        : ChevronsLeft
      : collapsed
        ? ChevronsLeft
        : ChevronsRight

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring shrink-0 rounded-md p-1.5 transition-colors focus-visible:ring-2 focus-visible:outline-none [-webkit-app-region:no-drag]"
      onClick={onToggle}
    >
      <Icon className="size-4" />
    </button>
  )
}
