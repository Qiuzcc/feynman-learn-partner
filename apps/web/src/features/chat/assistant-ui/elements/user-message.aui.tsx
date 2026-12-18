import { UserMessageAttachments } from '@/features/chat/assistant-ui/elements/attachment.aui'

import { Image as MessageImage } from '@/features/chat/assistant-ui/elements/image'

import { TooltipIconButton } from '@/features/chat/assistant-ui/elements/tooltip-icon-button'

import { isLatestMessageOfRole } from '@/features/chat/messages/message-actions'

import {
  ActionBarPrimitive,
  AuiIf,
  MessagePrimitive,
  type FileMessagePartComponent,
  type ImageMessagePartComponent,
  useAuiState,
} from '@assistant-ui/react'
import { CheckIcon, CopyIcon, PencilIcon } from 'lucide-react'
import { type FC } from 'react'

import { MessageTimestamp } from './message-timestamp.aui'
import { MessageFile } from './message-file.aui'

const UserFilePart: FileMessagePartComponent = part => (
  <div data-slot="aui_user-message-file" className="py-1">
    <MessageFile {...part} />
  </div>
)

const UserImagePart: ImageMessagePartComponent = part => (
  <div data-slot="aui_user-message-image" className="py-1">
    <MessageImage {...part} />
  </div>
)

export const UserMessage: FC = () => {
  return (
    <MessagePrimitive.Root
      data-slot="aui_user-message-root"
      className="fade-in slide-in-from-bottom-1 animate-in grid auto-rows-auto grid-cols-[minmax(72px,1fr)_auto] content-start gap-y-2 px-2 duration-150 [&:where(>*)]:col-start-2"
      data-role="user"
    >
      <UserMessageAttachments />

      <div className="aui-user-message-content-wrapper relative col-start-2 min-w-0">
        <div className="aui-user-message-content peer bg-muted text-body text-foreground rounded-(--composer-radius) px-4 py-2 wrap-break-word empty:hidden">
          <MessagePrimitive.Parts
            components={{ File: UserFilePart, Image: UserImagePart }}
          />
        </div>
        <div className="aui-user-action-bar-wrapper peer-empty:hidden mt-1 flex min-h-6 items-center justify-end gap-1">
          <UserActionBar />
        </div>
      </div>
    </MessagePrimitive.Root>
  )
}

const UserActionBar: FC = () => {
  const canEdit = useAuiState(s =>
    isLatestMessageOfRole(s.thread.messages, s.message.index, 'user'),
  )

  return (
    <ActionBarPrimitive.Root
      hideWhenRunning
      autohide="always"
      className="aui-user-action-bar-root flex items-center gap-1"
    >
      <MessageTimestamp />
      {canEdit ? (
        <ActionBarPrimitive.Edit
          render={
            <TooltipIconButton
              tooltip="编辑"
              className="aui-user-action-edit"
            />
          }
        >
          <PencilIcon />
        </ActionBarPrimitive.Edit>
      ) : null}
      <ActionBarPrimitive.Copy render={<TooltipIconButton tooltip="复制" />}>
        <AuiIf condition={s => s.message.isCopied}>
          <CheckIcon className="animate-in zoom-in-50 fade-in duration-200 ease-out" />
        </AuiIf>
        <AuiIf condition={s => !s.message.isCopied}>
          <CopyIcon className="animate-in zoom-in-75 fade-in duration-150" />
        </AuiIf>
      </ActionBarPrimitive.Copy>
    </ActionBarPrimitive.Root>
  )
}
