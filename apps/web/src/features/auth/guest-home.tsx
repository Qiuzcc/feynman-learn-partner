import { ArrowUp, ChevronDown, Globe } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PanelToggle } from '@/components/workspace/panel-toggle'
import { useWorkspaceLayout } from '@/components/workspace/workspace-context'
import { useAuth } from './auth-context'
import { useSession } from './session-provider'

export function GuestHome() {
  const { draft, setDraft, openAuth } = useAuth()
  const { state } = useSession()
  const { sidebarCollapsed, onToggleSidebar } = useWorkspaceLayout()
  return (
    <main className="flex h-full flex-col p-4">
      <PanelToggle
        side="left"
        collapsed={sidebarCollapsed}
        onToggle={onToggleSidebar}
      />
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 pb-16">
        <h1 className="text-center text-title font-semibold">今天想学点什么？</h1>
        {state.kind === 'guest' && state.expired && (
          <p role="status" className="text-center text-meta text-muted-foreground">
            登录已失效，请重新登录
          </p>
        )}
        <form
          className="flex w-full flex-col gap-2 rounded-3xl border border-foreground/10 bg-background p-3 shadow-sm focus-within:border-foreground/25"
          onSubmit={event => {
            event.preventDefault()
            openAuth('draft')
          }}
        >
          <textarea
            aria-label="消息输入框"
            rows={2}
            placeholder="问点什么…"
            enterKeyHint="send"
            className="aui-composer-input caret-primary placeholder:text-muted-foreground/60 max-h-48 min-h-10 w-full resize-none bg-transparent px-2.5 py-1 text-body leading-6 outline-none"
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
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              onClick={() => openAuth('login')}
            >
              选择模型
              <ChevronDown />
            </Button>
            <Button
              type="button"
              variant="ghost"
              aria-label="联网搜索"
              onClick={() => openAuth('login')}
            >
              <Globe />
            </Button>
            <Button
              type="submit"
              aria-label="发送"
              size="icon"
              className="ml-auto rounded-full"
            >
              <ArrowUp />
            </Button>
          </div>
        </form>
      </div>
    </main>
  )
}
