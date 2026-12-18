import { useChatActions } from '@/features/chat/chat-actions-context'

import { Button } from '@/components/ui/button'

import {
  ComposerPrimitive,
  MessagePrimitive,
  useAuiState,
} from '@assistant-ui/react'

import { type FC } from 'react'

export const EditComposer: FC = () => {
  const messageId = useAuiState(s => s.message.id)
  const canSend = useAuiState(s => s.composer.canSend)
  const { setReplaceFromMessageId, clearReplaceFromMessageId } =
    useChatActions()

  return (
    <MessagePrimitive.Root
      data-slot="aui_edit-composer-wrapper"
      className="flex flex-col px-2"
    >
      <ComposerPrimitive.Root
        className="aui-edit-composer-root border-foreground/10 focus-within:border-foreground/25 ms-auto flex w-full max-w-[85%] cursor-text flex-col rounded-(--composer-radius) border bg-(--composer-bg) transition-[border-color]"
        onSubmit={() => {
          if (canSend) setReplaceFromMessageId(messageId)
        }}
      >
        <ComposerPrimitive.Input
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
                onClick={clearReplaceFromMessageId}
              />
            }
          >
            取消
          </ComposerPrimitive.Cancel>
          <ComposerPrimitive.Send
            render={
              <Button
                size="sm"
                className="h-8 px-3"
                onClick={() => {
                  if (canSend) setReplaceFromMessageId(messageId)
                }}
              />
            }
          >
            更新
          </ComposerPrimitive.Send>
        </div>
      </ComposerPrimitive.Root>
    </MessagePrimitive.Root>
  )
}
