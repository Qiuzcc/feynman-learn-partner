import {
  ComposerForm,
  ComposerInput,
  PureComposer,
  SendButton,
} from './pure-composer'
import { ComposerAddAttachment, ComposerAttachments } from './attachment.aui'

import { SlashCommand } from './slash-command.aui'

import { TooltipIconButton } from './tooltip-icon-button'

import { Button } from '@/components/ui/button'

import {
  AuiIf,
  type AssistantState,
  ComposerPrimitive,
  useAuiState,
} from '@assistant-ui/react'
import { MicIcon, SquareIcon, PlayIcon } from 'lucide-react'
import { useContext, type FC, type Ref } from 'react'

import { ThreadActionsContext } from './thread-actions-context'
import { ThreadComponentsContext } from './thread-components-context'

const shouldShowComposerResume = (s: AssistantState) =>
  !!s.thread.canResume && s.composer.type === 'thread' && s.composer.isEmpty

export const Composer: FC<{
  inputRef?: Ref<HTMLTextAreaElement>
  autoFocus: boolean
  canEditInput?: boolean
  canSend: boolean
  sendDisabledReason?: string | { placeholder: string; disableTools?: boolean }
}> = ({
  inputRef,
  autoFocus,
  canSend,
  canEditInput = canSend,
  sendDisabledReason,
}) => {
  const { slashCommand } = useContext(ThreadActionsContext)
  const reason = canSend ? undefined : sendDisabledReason
  const hint = typeof reason === 'string' ? reason : reason?.placeholder
  const toolsDisabled = typeof reason === 'object' && !!reason.disableTools
  const { composerExtra, ComposerContextUsage } = useContext(
    ThreadComponentsContext,
  )
  return (
    <ComposerPrimitive.Root
      render={<ComposerForm />}
      onSubmit={event => {
        if (!canSend) event.preventDefault()
      }}
    >
      <ComposerPrimitive.TriggerPopoverRoot>
        {slashCommand ? <SlashCommand {...slashCommand} /> : null}
        <ComposerPrimitive.AttachmentDropzone
          render={
            <PureComposer
              attachments={<ComposerAttachments />}
              input={
                <ComposerPrimitive.Input
                  ref={inputRef}
                  render={<ComposerInput />}
                  placeholder={hint ?? '问点什么，或输入 / 唤起命令…'}
                  aria-description={hint}
                  title={hint}
                  autoFocus={autoFocus}
                  disabled={!canEditInput}
                  enterKeyHint={canSend ? 'send' : 'enter'}
                  submitMode={canSend ? 'enter' : 'none'}
                />
              }
              startActions={
                <>
                  <ComposerAddAttachment disabled={toolsDisabled} />
                  {composerExtra}
                </>
              }
              endActions={
                <>
                  {ComposerContextUsage ? (
                    <ComposerContextUsage disabled={toolsDisabled} />
                  ) : null}
                  <ComposerControls canSend={canSend} hint={hint} />
                </>
              }
            />
          }
        />
      </ComposerPrimitive.TriggerPopoverRoot>
    </ComposerPrimitive.Root>
  )
}

const ComposerControls: FC<{ canSend: boolean; hint?: string }> = ({
  canSend,
  hint,
}) => {
  // The stop control only cancels the send while no run it could stop is going.
  const isSending = useAuiState(
    s =>
      s.composer.submission !== undefined &&
      !(s.thread.isRunning && s.thread.capabilities.cancel),
  )

  return (
    <>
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
        <span className="inline-flex" title={hint}>
          <ComposerPrimitive.Send
            disabled={!canSend}
            render={<SendButton aria-description={hint} />}
          />
        </span>
      </AuiIf>
      <AuiIf condition={shouldShowComposerResume}>
        <ComposerPrimitive.Resume
          disabled={!canSend}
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
          (s.thread.voice === undefined || s.composer.submission !== undefined)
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
    </>
  )
}
