import { HardDrive, RefreshCw, WifiOff } from 'lucide-react'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { PanelToggle } from '@/components/workspace/panel-toggle'
import { useDesktopTrafficLightInset } from '@/components/workspace/use-desktop-traffic-light-inset'
import { useWorkspaceLayout } from '@/components/workspace/workspace-context'
import { useSession } from '@/features/auth/session-provider'

export function OfflinePage() {
  const { sidebarCollapsed, onToggleSidebar } = useWorkspaceLayout()
  const reserveTrafficLights = useDesktopTrafficLightInset(sidebarCollapsed)
  const { state, verify, signOut } = useSession()
  const busy = state.kind === 'checking'
  const storage = 'reason' in state && state.reason === 'storage'
  const logout = state.kind === 'signingOut'
  const Icon = storage ? HardDrive : WifiOff
  const title = storage
    ? busy
      ? '正在检查本地存储…'
      : '无法访问本地存储'
    : busy
      ? '正在重新连接…'
      : '无法连接到服务'
  const hint = storage
    ? '请允许本地存储并确认有可用空间。验证完成前，私人内容将保持锁定。'
    : busy
      ? '正在检查服务是否可用…'
      : '请确认后端服务已启动，然后重试。'
  const action = storage ? (logout ? '重试退出' : '重新检查') : '重新连接'

  return (
    <main className="flex h-full flex-col">
      <header
        className={cn(
          'flex h-14 shrink-0 items-center [-webkit-app-region:drag]',
          reserveTrafficLights ? 'pl-20' : 'pl-4',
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
          <Icon aria-hidden="true" className="size-8" strokeWidth={1.6} />
        </span>
        <div role={busy ? 'status' : 'alert'}>
          <h1 className="text-title font-semibold">{title}</h1>
          <p className="mt-2 text-body text-muted-foreground">{hint}</p>
        </div>
        <Button
          className="h-10 min-w-32 gap-2 rounded-xl px-5"
          disabled={busy}
          onClick={() => void (logout ? signOut() : verify())}
        >
          <RefreshCw
            aria-hidden="true"
            className={busy ? 'motion-safe:animate-spin' : undefined}
          />
          {busy ? (storage ? '检查中' : '连接中') : action}
        </Button>
      </div>
    </main>
  )
}
