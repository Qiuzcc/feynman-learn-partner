import { chatStyles } from '@/components/chat/chat-styles'
import {
  ComposerAddAttachment,
  ComposerAttachments,
} from '@/features/chat/assistant-ui/elements/attachment.aui'

import { KnowledgeDocSlashCommand } from '@/features/chat/assistant-ui/elements/slash-command.aui'

import { TooltipIconButton } from '@/features/chat/assistant-ui/elements/tooltip-icon-button'

import { Button } from '@/components/ui/button'

import {
  AuiIf,
  type AssistantState,
  ComposerPrimitive,
  useAuiState,
} from '@assistant-ui/react'
import { ArrowUpIcon, MicIcon, SquareIcon, PlayIcon } from 'lucide-react'
import { useContext, type FC } from 'react'

import { ThreadComponentsContext } from './thread-components-context'

const shouldShowComposerResume = (s: AssistantState) =>
  !!s.thread.canResume && s.composer.type === 'thread' && s.composer.isEmpty

export const Composer: FC<{
  autoFocus: boolean
  onKnowledgeDocCommand?: (() => void) | undefined
  canSend: boolean
  sendDisabledReason?: string
}> = ({ autoFocus, onKnowledgeDocCommand, canSend, sendDisabledReason }) => {
  return (
    <ComposerPrimitive.Root className="aui-composer-root relative flex w-full flex-col">
      <ComposerPrimitive.TriggerPopoverRoot>
        {onKnowledgeDocCommand ? (
          <KnowledgeDocSlashCommand onExecute={onKnowledgeDocCommand} />
        ) : null}
        <ComposerPrimitive.AttachmentDropzone
          render={
            <div
              data-slot="aui_composer-shell"
              className={chatStyles.shell}
            />
          }
        >
          <ComposerAttachments />
          <ComposerPrimitive.Input
            placeholder="问点什么，或输入 / 唤起命令…"
            className={chatStyles.input}
            rows={1}
            autoFocus={autoFocus}
            enterKeyHint="send"
            aria-label="消息输入框"
            disabled={!canSend}
          />
          <ComposerAction canSend={canSend} />
          {!canSend && sendDisabledReason ? (
            <p
              role="alert"
              className="text-destructive px-2.5 pb-1 text-caption"
            >
              {sendDisabledReason}
            </p>
          ) : null}
        </ComposerPrimitive.AttachmentDropzone>
      </ComposerPrimitive.TriggerPopoverRoot>
    </ComposerPrimitive.Root>
  )
}

const ComposerAction: FC<{ canSend: boolean }> = ({ canSend }) => {
  const { ComposerExtra, ComposerContextUsage } = useContext(
    ThreadComponentsContext,
  )
  // The stop control only cancels the send while no run it could stop is going.
  const isSending = useAuiState(
    s =>
      s.composer.submission !== undefined &&
      !(s.thread.isRunning && s.thread.capabilities.cancel),
  )

  return (
    <div className={chatStyles.actions}>
      {ComposerExtra ? (
        <div className={chatStyles.start}>
          <ComposerAddAttachment />
          <ComposerExtra />
        </div>
      ) : (
        <ComposerAddAttachment />
      )}
      <div className={chatStyles.end}>
        {ComposerContextUsage ? <ComposerContextUsage /> : null}
        <AuiIf condition={s => s.thread.capabilities.dictation}>
          <AuiIf condition={s => s.composer.dictation == null}>
            <ComposerPrimitive.Dictate
              render={
                <TooltipIconButton
                  tooltip="语音输入"
                  side="bottom"
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="aui-composer-dictate text-muted-foreground hover:text-foreground size-7 rounded-full"
                  aria-label="开始语音输入"
                />
              }
            >
              <MicIcon className="aui-composer-dictate-icon size-4" />
            </ComposerPrimitive.Dictate>
          </AuiIf>
          <AuiIf condition={s => s.composer.dictation != null}>
            <ComposerPrimitive.StopDictation
              render={
                <TooltipIconButton
                  tooltip="停止听写"
                  side="bottom"
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="aui-composer-stop-dictation text-destructive size-7 rounded-full"
                  aria-label="停止语音输入"
                />
              }
            >
              <SquareIcon className="aui-composer-stop-dictation-icon size-3.5 animate-pulse fill-current" />
            </ComposerPrimitive.StopDictation>
          </AuiIf>
        </AuiIf>
        <AuiIf
          condition={s =>
            (!s.composer.canCancel ||
              (s.thread.voice !== undefined &&
                s.composer.submission === undefined)) &&
            !shouldShowComposerResume(s)
          }
        >
          <ComposerPrimitive.Send
            render={
              <TooltipIconButton
                tooltip="发送消息"
                side="bottom"
                type="button"
                variant="default"
                size="icon"
                className={chatStyles.send}
                aria-label="发送消息"
                disabled={!canSend}
              />
            }
          >
            <ArrowUpIcon className="aui-composer-send-icon size-4" />
          </ComposerPrimitive.Send>
        </AuiIf>
        <AuiIf condition={shouldShowComposerResume}>
          <ComposerPrimitive.Resume
            render={
              <TooltipIconButton
                tooltip="继续生成"
                side="bottom"
                type="button"
                variant="default"
                size="icon"
                className="aui-composer-resume size-7 rounded-full"
                aria-label="继续生成"
              />
            }
          >
            <PlayIcon className="aui-composer-resume-icon size-4" />
          </ComposerPrimitive.Resume>
        </AuiIf>
        <AuiIf
          condition={s =>
            s.composer.canCancel &&
            (s.thread.voice === undefined ||
              s.composer.submission !== undefined)
          }
        >
          <ComposerPrimitive.Cancel
            render={
              <Button
                type="button"
                variant="default"
                size="icon"
                className="aui-composer-cancel size-7 rounded-full"
                aria-label={isSending ? '取消发送' : '停止生成'}
              />
            }
          >
            <SquareIcon className="aui-composer-cancel-icon size-3.5 fill-current" />
          </ComposerPrimitive.Cancel>
        </AuiIf>
      </div>
    </div>
  )
}
