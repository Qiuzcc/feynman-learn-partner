import { ComposerPrimitive, type TriggerAdapter } from '@assistant-ui/react'
import { useMemo } from 'react'

import type { ThreadSlashCommand } from './thread-actions-context'

export function SlashCommand({
  item,
  disabled,
  onExecute,
}: ThreadSlashCommand) {
  const adapter = useMemo<TriggerAdapter>(() => {
    const text = `${item.label}${item.description ?? ''}`.toLowerCase()
    return {
      categories: () => [],
      categoryItems: () => [],
      search: query =>
        text.includes(query.trim().toLowerCase()) ? [item] : [],
    }
  }, [item])

  return (
    <ComposerPrimitive.TriggerPopover
      char="/"
      adapter={adapter}
      className="aui-composer-command-popover bg-popover text-popover-foreground absolute bottom-full left-0 z-30 mb-2 w-72 rounded-md border p-1 shadow-md"
    >
      <ComposerPrimitive.TriggerPopover.Action
        onExecute={() => {
          if (!disabled) onExecute()
        }}
        removeOnExecute
      />
      <ComposerPrimitive.TriggerPopoverItems>
        {items =>
          items.map((item, index) => (
            <ComposerPrimitive.TriggerPopoverItem
              key={item.id}
              item={item}
              index={index}
              disabled={disabled}
              className="aui-composer-command-item hover:bg-accent data-[highlighted]:bg-accent flex w-full flex-col items-start gap-0.5 rounded-sm px-2 py-1.5 text-start text-sm outline-none disabled:pointer-events-none disabled:opacity-50"
            >
              <span className="font-medium">{item.label}</span>
              {item.description ? (
                <span className="text-muted-foreground text-xs">
                  {item.description}
                </span>
              ) : null}
            </ComposerPrimitive.TriggerPopoverItem>
          ))
        }
      </ComposerPrimitive.TriggerPopoverItems>
    </ComposerPrimitive.TriggerPopover>
  )
}
