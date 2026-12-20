import { Popover } from '@base-ui/react/popover'
import type { ComponentProps } from 'react'

import { cn } from '@/lib/utils'

export function ComposerPopover({
  align,
  className,
  ...props
}: ComponentProps<typeof Popover.Popup> & { align: 'start' | 'end' }) {
  return (
    <Popover.Portal>
      <Popover.Positioner
        side="top"
        align={align}
        sideOffset={8}
        collisionPadding={8}
        className="z-50"
      >
        <Popover.Popup
          {...props}
          className={cn(
            'max-h-(--available-height) max-w-(--available-width) origin-(--transform-origin) overflow-y-auto overscroll-contain rounded-2xl border border-foreground/10 bg-popover p-3 text-popover-foreground shadow-[0_2px_5px_rgb(20_30_55/0.05),0_10px_32px_rgb(20_30_55/0.10)] outline-none dark:shadow-black/25',
            'motion-safe:data-open:animate-in motion-safe:data-open:fade-in-0 motion-safe:data-open:zoom-in-95 duration-150',
            className,
          )}
        />
      </Popover.Positioner>
    </Popover.Portal>
  )
}
