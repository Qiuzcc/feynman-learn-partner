import { ThreadActionsContext } from './thread-actions-context'

import { Button } from '@/components/ui/button'

import {
  ComposerPrimitive,
  MessagePrimitive,
  useAuiState,
} from '@assistant-ui/react'

import { useContext, type FC } from 'react'

export const EditComposer: FC = () => {
  const messageId = useAuiState(s => s.message.id)
  const {
    onEditSubmit,
    onEditCancel,
    canSend: allowed = true,
  } = useContext(ThreadActionsContext)
  const canSend = useAuiState(s => s.composer.canSend) && allowed

  return (
    <MessagePrimitive.Root
      data-slot="aui_edit-composer-wrapper"
      className="flex flex-col px-2"
    >
      <ComposerPrimitive.Root
        className="aui-edit-composer-root border-foreground/10 focus-within:border-foreground/25 ms-auto flex w-full max-w-[85%] cursor-text flex-col rounded-(--composer-radius) border bg-(--composer-bg) transition-[border-color]"
        onSubmit={event => {
          if (!canSend) event.preventDefault()
          else onEditSubmit?.(messageId)
        }}
      >
        <ComposerPrimitive.Input
          submitMode={allowed ? 'enter' : 'none'}
          className="aui-edit-composer-input text-foreground min-h-14 w-full resize-none bg-transparent px-4 pt-3 pb-1 text-body outline-none"
          autoFocus
        />
        <div className="aui-edit-composer-footer mx-2.5 mb-2.5 flex items-center gap-1.5 self-end">
          <ComposerPrimitive.Cancel
            render={
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-3"
                onClick={onEditCancel}
              />
            }
          >
            取消
          </ComposerPrimitive.Cancel>
          <Button
            type="submit"
            size="sm"
            className="h-8 px-3"
            disabled={!canSend}
          >
            更新
          </Button>
        </div>
      </ComposerPrimitive.Root>
    </MessagePrimitive.Root>
  )
}
