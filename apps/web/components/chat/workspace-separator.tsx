'use client'

import { Separator } from 'react-resizable-panels'

/** 三栏之间的分隔条：1px 视觉线 + hover/focus 高亮，拖拽热区由库负责。 */
export function WorkspaceSeparator() {
  return (
    <Separator className="group focus-visible:ring-ring relative w-1.5 shrink-0 outline-none focus-visible:ring-2">
      <span className="bg-border group-hover:bg-primary/60 group-focus-visible:bg-primary absolute inset-y-0 left-1/2 w-px -translate-x-1/2 transition-colors" />
    </Separator>
  )
}
