import { formatMessageTime } from '@/features/chat/messages/message-time'

import { cn } from '@/lib/utils'
import { useAuiState } from '@assistant-ui/react'

import { type FC } from 'react'

export const MessageTimestamp: FC<{ className?: string }> = ({ className }) => {
  const createdAt = useAuiState(s => s.message.metadata.custom.createdAt)
  const formatted = formatMessageTime(createdAt)
  if (!formatted) return null

  return (
    <time
      data-slot="aui_message-timestamp"
      dateTime={typeof createdAt === 'string' ? createdAt : undefined}
      className={cn(
        'text-muted-foreground text-caption tabular-nums',
        className,
      )}
    >
      {formatted}
    </time>
  )
}
