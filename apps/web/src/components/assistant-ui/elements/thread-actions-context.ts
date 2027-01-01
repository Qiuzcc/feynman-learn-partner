import type { TriggerItem } from '@assistant-ui/react'
import { createContext } from 'react'

export type ThreadSlashCommand = {
  item: TriggerItem
  disabled: boolean
  onExecute: () => void
}

export type ThreadActions = {
  canSend?: boolean
  editableMessageId?: string | null
  slashCommand?: ThreadSlashCommand
  forkDisabled?: boolean
  forkingMessageId?: string | null
  onFork?: (messageId: string) => Promise<boolean>
  /** 在编辑请求发出前同步通知调用方。 */
  onEditSubmit?: (messageId: string) => void
  onEditCancel?: () => void
}

export const EMPTY_ACTIONS: ThreadActions = {}
export const ThreadActionsContext = createContext<ThreadActions>(EMPTY_ACTIONS)
