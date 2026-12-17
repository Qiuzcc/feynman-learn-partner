import { RefreshCw, WifiOff } from 'lucide-react'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { PanelToggle } from '@/components/workspace/panel-toggle'
import { useWorkspaceLayout } from '@/components/workspace/workspace-context'
import { useSession } from '@/features/auth/session-provider'

export function OfflinePage() {
  const { sidebarCollapsed, onToggleSidebar } = useWorkspaceLayout()
  const { state, verify } = useSession()
  const busy = state.kind === 'checking'

  return (
    <main className="flex h-full flex-col">
      <header
        className={cn(
          'flex h-14 shrink-0 items-center [-webkit-app-region:drag]',
          sidebarCollapsed ? 'pl-10' : 'pl-4',
        )}
      >
        <PanelToggle
          side="left"
          collapsed={sidebarCollapsed}
          onToggle={onToggleSidebar}
        />
      </header>
      <div className="flex flex-1 flex-col items-center justify-center gap-5 px-6 pb-14 text-center">
        <span className="grid size-15 place-items-center rounded-2xl bg-primary-soft text-primary">
          <WifiOff aria-hidden="true" className="size-8" strokeWidth={1.6} />
        </span>
        <div role={busy ? 'status' : 'alert'}>
          <h1 className="text-title font-semibold">
            {busy ? '正在重新连接…' : '无法连接到服务'}
          </h1>
          <p className="mt-2 text-body text-muted-foreground">
            {busy ? '正在检查服务是否可用…' : '请确认后端服务已启动，然后重试。'}
          </p>
        </div>
        <Button
          className="h-10 min-w-32 gap-2 rounded-xl px-5"
          disabled={busy}
          onClick={() => void verify()}
        >
          <RefreshCw
            aria-hidden="true"
            className={busy ? 'motion-safe:animate-spin' : undefined}
          />
          {busy ? '连接中' : '重新连接'}
        </Button>
      </div>
    </main>
  )
}
