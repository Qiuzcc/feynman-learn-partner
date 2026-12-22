import { Popover } from '@base-ui/react/popover'
import type { ReactNode } from 'react'
import type { AuthIntent } from '@/features/auth/auth-context'
import { BookOpen, Mic, Settings, Sparkles, UserRound } from 'lucide-react'
import { useLocation, useNavigate } from '@tanstack/react-router'

import { ThemeSwitch } from '@/components/theme/theme-switch'
import { Button } from '@/components/ui/button'
import { useDesktopWindowed } from '@/components/workspace/use-desktop-traffic-light-inset'
import { cn } from '@/lib/utils'

type AppSidebarProps = {
  onNavigate?: () => void
  primaryAction: ReactNode
  children: ReactNode
  guest?: boolean
  anonymous?: boolean
  offline?: boolean
  name?: string
  openAuth?: (intent: AuthIntent) => void
}

export function AppSidebar({
  onNavigate,
  primaryAction,
  children,
  guest,
  anonymous,
  offline,
  name,
  openAuth,
}: AppSidebarProps) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const isDesktopWindowed = useDesktopWindowed()

  return (
    <aside className="bg-sidebar flex h-full min-w-0 flex-col">
      {/* 上区：标题栏占位 + 应用标题 + 主操作 + 学习入口 */}
      <div data-testid="sidebar-top" className="flex-none border-b">
        <div
          className={cn(
            'flex items-center [-webkit-app-region:drag]',
            // 桌面窗口化时红绿灯悬在左上角，需要额外垂直和水平留白。
            isDesktopWindowed ? 'h-14 pl-4' : 'h-5',
          )}
        />
        <div className="flex items-center gap-2.5 px-4 pb-3">
          <span className="grid size-7 place-items-center rounded-[9px] bg-primary-soft text-primary">
            <Sparkles aria-hidden="true" className="size-4" />
          </span>
          <span className="text-title font-semibold">费曼学习搭档</span>
        </div>
        <nav
          aria-label="主导航"
          className="flex flex-col gap-0.5 px-2 pb-2.5 my-1"
        >
          {primaryAction}
          {(
            [
              { path: '/knowledge', label: '知识库', Icon: BookOpen },
              { path: '/retellings', label: '费曼复述', Icon: Mic },
            ] as const
          ).map(({ path, label, Icon }) => {
            const active = pathname === path || pathname.startsWith(path + '/')
            return (
              <button
                type="button"
                key={path}
                disabled={offline}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'disabled:pointer-events-none disabled:opacity-50 hover:bg-accent flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-body text-foreground hover:text-foreground',
                  active && 'bg-primary-soft font-medium text-primary',
                )}
                onClick={() => {
                  onNavigate?.()
                  if (guest && !anonymous) openAuth?.({ path })
                  else void navigate({ to: path })
                }}
              >
                <Icon
                  aria-hidden="true"
                  className={cn(
                    'size-4 text-muted-foreground',
                    active && 'text-primary',
                  )}
                />
                {label}
              </button>
            )
          })}
        </nav>
      </div>

      {/* 中区：由组合层注入内容 */}
      <div
        data-testid="sidebar-middle"
        className="flex min-h-0 flex-1 flex-col"
      >
        {children}
      </div>

      {/* 下区：主题切换 + 设置入口 */}
      <div
        data-testid="sidebar-bottom"
        className="flex flex-none items-center justify-between border-t p-2"
      >
        {guest && (
          <Popover.Root>
            <Popover.Trigger className="inline-flex items-center gap-1 rounded-md p-1.5 text-body hover:bg-accent">
              <UserRound className="size-4" />
              游客
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Positioner side="top" sideOffset={8} className="z-50">
                <Popover.Popup className="max-w-64 rounded-xl border bg-popover p-4 shadow-md text-meta">
                  游客记录临时保存，连续 7
                  天未使用将清理。清除浏览器数据、会话失效或切换账号后可能提前失去访问权限。
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>
        )}
        <Button
          type="button"
          variant="ghost"
          className="mr-auto min-w-0 shrink disabled:opacity-50"
          disabled={offline}
          aria-label={guest ? '登录' : name || '账户设置'}
          onClick={() => {
            onNavigate?.()
            if (guest) openAuth?.('login')
            else void navigate({ to: '/settings/account' })
          }}
        >
          {!guest && (
            <span
              aria-hidden
              className="grid size-6 shrink-0 place-items-center rounded-full bg-primary-soft text-primary"
            >
              {Array.from(name || '?')[0]?.toUpperCase()}
            </span>
          )}
          <span className="truncate">{guest ? '登录' : name}</span>
        </Button>
        <ThemeSwitch />
        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          className="text-muted-foreground hover:text-foreground disabled:opacity-50"
          disabled={offline}
          aria-label="设置"
          title="设置"
          aria-current={pathname === '/settings' ? 'page' : undefined}
          onClick={() => {
            onNavigate?.()
            void navigate({ to: guest ? '/settings/appearance' : '/settings' })
          }}
        >
          <Settings aria-hidden="true" />
        </Button>
      </div>
    </aside>
  )
}
