import type { ReactNode } from 'react'
import type { AuthIntent } from '@/features/auth/auth-context'
import { BookOpen, Settings, Sparkles, UserRound } from 'lucide-react'
import { useLocation, useNavigate } from '@tanstack/react-router'

import { ThemeSwitch } from '@/components/theme/theme-switch'
import { Button } from '@/components/ui/button'
import { useDesktopWindowed } from '@/components/workspace/use-desktop-traffic-light-inset'
import { cn } from '@/lib/utils'

type AppSidebarProps = {
  primaryAction: ReactNode
  children: ReactNode
  guest?: boolean
  offline?: boolean
  collapsed?: boolean
  name?: string
  openAuth?: (intent: AuthIntent) => void
}

export function AppSidebar({
  primaryAction,
  children,
  guest,
  offline,
  name,
  openAuth,
  collapsed,
}: AppSidebarProps) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const isDesktopWindowed = useDesktopWindowed()

  return (
    <aside className="bg-sidebar flex h-full min-w-0 flex-col">
      {/* 上区：标题栏占位 + 应用标题 + 主操作 + 知识库入口 */}
      <div
        hidden={collapsed}
        data-testid="sidebar-top"
        className="flex-none border-b"
      >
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
          <button
            type="button"
            disabled={offline}
            aria-current={pathname === '/knowledge' ? 'page' : undefined}
            className={cn(
              'disabled:pointer-events-none disabled:opacity-50 hover:bg-accent flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-body text-foreground hover:text-foreground',
              pathname === '/knowledge' &&
                'bg-primary-soft font-medium text-primary',
            )}
            onClick={() =>
              guest
                ? openAuth?.({ path: '/knowledge' })
                : navigate({ to: '/knowledge' })
            }
          >
            <BookOpen
              aria-hidden="true"
              className={cn(
                'size-4 text-muted-foreground',
                pathname === '/knowledge' && 'text-primary',
              )}
            />
            知识库
          </button>
        </nav>
      </div>

      {/* 中区：由组合层注入内容 */}
      <div
        data-testid="sidebar-middle"
        className="flex min-h-0 flex-1 flex-col"
      >
        {!collapsed && children}
      </div>

      {/* 下区：主题切换 + 设置入口 */}
      <div
        data-testid="sidebar-bottom"
        className={cn(
          'flex flex-none items-center justify-between border-t p-2',
          collapsed && 'flex-col',
        )}
      >
        <Button
          type="button"
          variant="ghost"
          size={collapsed ? 'icon-lg' : 'default'}
          className="mr-auto min-w-0 shrink disabled:opacity-50"
          disabled={offline}
          aria-label={guest ? '登录' : name || '账户设置'}
          onClick={() =>
            guest ? openAuth?.('login') : navigate({ to: '/settings/account' })
          }
        >
          {guest ? (
            <UserRound />
          ) : (
            <span
              aria-hidden
              className="grid size-6 shrink-0 place-items-center rounded-full bg-primary-soft text-primary"
            >
              {Array.from(name || '?')[0]?.toUpperCase()}
            </span>
          )}
          {!collapsed && (
            <span className="truncate">{guest ? '登录' : name}</span>
          )}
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
          onClick={() =>
            navigate({ to: guest ? '/settings/appearance' : '/settings' })
          }
        >
          <Settings aria-hidden="true" />
        </Button>
      </div>
    </aside>
  )
}
