import { readPublicStatus } from '@/lib/http/public-services'
import { PublicModelMenu } from '@/components/workspace/public-model-menu'
import { useRef, useEffect, useState } from 'react'
import { ContextUsageTrigger } from '@/components/assistant-ui/elements/context-usage-trigger'
import {
  AttachmentButton,
  ComposerForm,
  ComposerInput,
  ModelTrigger,
  PureComposer,
  SendButton,
} from '@/components/assistant-ui/elements/pure-composer'
import {
  ThreadContent,
  ThreadFooter,
  ThreadFrame,
  ThreadViewport,
} from '@/components/assistant-ui/elements/thread-layout'
import {
  SuggestionButton,
  WelcomeSuggestions,
} from '@/components/assistant-ui/elements/welcome-suggestions'
import { DraftToolbar } from '@/components/workspace/draft-toolbar'
import { WelcomeHero } from '@/components/welcome-hero'
import { useDesktopTrafficLightInset } from '@/components/workspace/use-desktop-traffic-light-inset'
import { useWorkspaceLayout } from '@/components/workspace/workspace-context'
import { GuestEntryFeedback } from './service-feedback'
import { useAuth } from './auth-context'
import { useSession } from './session-provider'

const guestSuggestions = [
  '为什么天空是蓝色的？请用生活中的例子解释',
  '用费曼学习法带我理解什么是复利',
  '我想学会递归，可以从一个简单的问题开始吗？',
]

export function GuestHome() {
  const { state } = useSession()
  const { sidebarCollapsed, onToggleSidebar } = useWorkspaceLayout()
  const reserveTrafficLights = useDesktopTrafficLightInset(sidebarCollapsed)

  return (
    <ThreadFrame role="main">
      <DraftToolbar
        {...{ sidebarCollapsed, onToggleSidebar, reserveTrafficLights }}
      />
      <ThreadViewport>
        <ThreadContent centered>
          <WelcomeHero />
          {state.kind === 'guest' && state.expired && (
            <p
              role="status"
              className="text-center text-meta text-muted-foreground"
            >
              登录已失效，请重新登录
            </p>
          )}
          <ThreadFooter>
            <GuestComposer />
          </ThreadFooter>
        </ThreadContent>
      </ThreadViewport>
    </ThreadFrame>
  )
}

function GuestComposer() {
  const { draft, setDraft, openAuth, beginGuest, starting, guestProblem } =
    useAuth()
  const { state } = useSession()
  const [model, setModel] = useState<string | null>(null)
  useEffect(() => {
    if (state.kind !== 'guest') return
    const controller = new AbortController()
    void readPublicStatus(controller.signal)
      .then(s => {
        if (!controller.signal.aborted && s)
          setModel(s.model.displayName ?? '公共模型')
      })
      .catch(() => {})
    return () => controller.abort()
  }, [state.kind])
  const input = useRef<HTMLTextAreaElement>(null)
  const login = () => openAuth('login')
  const isEmpty = !draft.trim()
  const notice =
    !isEmpty && guestProblem?.source === 'send' ? guestProblem : null

  return (
    <>
      <ComposerForm
        onSubmit={event => {
          event.preventDefault()
          if (!isEmpty && !starting) beginGuest?.({ type: 'send', text: draft })
        }}
      >
        <PureComposer
          input={
            <ComposerInput
              ref={input}
              value={draft}
              onChange={event => setDraft(event.target.value)}
              onKeyDown={event => {
                if (
                  event.key === 'Enter' &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault()
                  event.currentTarget.form?.requestSubmit()
                }
              }}
            />
          }
          startActions={
            <>
              <AttachmentButton onClick={login} />
              {model ? (
                <PublicModelMenu displayName={model} />
              ) : (
                <ModelTrigger onClick={login} />
              )}
            </>
          }
          endActions={
            <>
              <ContextUsageTrigger percent={0} onClick={login} />
              <SendButton type="submit" disabled={isEmpty || starting} />
            </>
          }
        />
      </ComposerForm>
      {/* 提示与推荐问题占用同一行，隐藏推荐时仍保留高度。 */}
      <div className="grid min-w-0">
        <div className="col-start-1 row-start-1 min-w-0">
          <WelcomeSuggestions hasText={!isEmpty}>
            {guestSuggestions.map(prompt => (
              <SuggestionButton
                key={prompt}
                value={prompt}
                onClick={() => {
                  setDraft(prompt)
                  input.current?.focus()
                }}
              >
                {prompt}
              </SuggestionButton>
            ))}
          </WelcomeSuggestions>
        </div>
        {notice && (
          <div className="col-start-1 row-start-1 -mt-1 self-start min-w-0">
            <GuestEntryFeedback
              problem={notice}
              onDismiss={() => {
                notice.dismiss()
                input.current?.focus()
              }}
            />
          </div>
        )}
      </div>
    </>
  )
}
