import { ArrowUp, ChevronDown, Globe, Plus } from 'lucide-react'
import { useRef } from 'react'
import { chatStyles } from '@/components/chat/chat-styles'
import { DraftToolbar } from '@/components/chat/draft-toolbar'
import {
  SuggestionButton,
  WelcomeSuggestions,
} from '@/components/chat/welcome-suggestions'
import { Button } from '@/components/ui/button'
import { useDesktopTrafficLightInset } from '@/components/workspace/use-desktop-traffic-light-inset'
import { useWorkspaceLayout } from '@/components/workspace/workspace-context'
import { WelcomeHero } from '@/features/chat/components/welcome-hero'
import { cn } from '@/lib/utils'
import { useAuth } from './auth-context'
import { useSession } from './session-provider'

const guestSuggestions = [
  '为什么天空是蓝色的？请用生活中的例子解释',
  '用费曼学习法带我理解什么是复利',
  '我想学会递归，可以从一个简单的问题开始吗？',
]

export function GuestHome() {
  const { draft, setDraft, openAuth } = useAuth()
  const { state } = useSession()
  const { sidebarCollapsed, onToggleSidebar } = useWorkspaceLayout()
  const reserveTrafficLights = useDesktopTrafficLightInset(sidebarCollapsed)
  const input = useRef<HTMLTextAreaElement>(null)
  const login = () => openAuth('login')

  return (
    <main className={chatStyles.root}>
      <DraftToolbar
        {...{ sidebarCollapsed, onToggleSidebar, reserveTrafficLights }}
      />
      <div data-slot="aui_thread-viewport" className={chatStyles.viewport}>
        <div
          data-slot="aui_thread-content"
          className={cn(chatStyles.content, 'justify-center')}
        >
          <WelcomeHero />
          {state.kind === 'guest' && state.expired && (
            <p
              role="status"
              className="text-center text-meta text-muted-foreground"
            >
              登录已失效，请重新登录
            </p>
          )}
          <div
            data-slot="aui_thread-viewport-footer"
            className={chatStyles.footer}
          >
            <form
              data-slot="aui_composer-shell"
              className={chatStyles.shell}
              onSubmit={event => {
                event.preventDefault()
                openAuth('draft')
              }}
            >
              <textarea
                ref={input}
                aria-label="消息输入框"
                rows={1}
                placeholder="问点什么…"
                enterKeyHint="send"
                className={cn(chatStyles.input, 'field-sizing-content')}
                value={draft}
                onChange={event => setDraft(event.target.value)}
                onKeyDown={event => {
                  if (
                    event.key === 'Enter' &&
                    !event.shiftKey &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault()
                    openAuth('draft')
                  }
                }}
              />
              <div className={chatStyles.actions}>
                <div className={chatStyles.start}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="添加附件"
                    className={chatStyles.attachment}
                    onClick={login}
                  >
                    <Plus className="size-4" />
                  </Button>
                  <button
                    type="button"
                    className={chatStyles.model}
                    onClick={login}
                  >
                    <span className="truncate">选择模型</span>
                    <ChevronDown className="size-3 opacity-70" aria-hidden />
                  </button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground hover:text-foreground size-7 rounded-full"
                    aria-label="联网搜索"
                    onClick={login}
                  >
                    <Globe className="size-4" />
                  </Button>
                </div>
                <Button
                  type="submit"
                  aria-label="发送"
                  size="icon"
                  className={chatStyles.send}
                >
                  <ArrowUp className="size-4" />
                </Button>
              </div>
            </form>
            <WelcomeSuggestions hidden={draft.length > 0}>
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
        </div>
      </div>
    </main>
  )
}
