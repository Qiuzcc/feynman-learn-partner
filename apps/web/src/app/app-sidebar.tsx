import type { ReactNode } from 'react'
import { BookOpen, Settings, Sparkles } from 'lucide-react'
import { useLocation, useNavigate } from '@tanstack/react-router'

import { ThemeSwitch } from '@/components/theme/theme-switch'
import { Button } from '@/components/ui/button'
import { useDesktopWindowed } from '@/components/workspace/use-desktop-traffic-light-inset'
import { cn } from '@/lib/utils'

type AppSidebarProps = {
  primaryAction: ReactNode
  children: ReactNode
}

export function AppSidebar({ primaryAction, children }: AppSidebarProps) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const isDesktopWindowed = useDesktopWindowed()

  return (
    <aside className="bg-sidebar flex h-full min-w-0 flex-col">
      {/* 上区：标题栏占位 + 应用标题 + 主操作 + 知识库入口 */}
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
          <button
            type="button"
            aria-current={pathname === '/knowledge' ? 'page' : undefined}
            className={cn(
              'hover:bg-accent flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-body text-foreground hover:text-foreground',
              pathname === '/knowledge' &&
                'bg-primary-soft font-medium text-primary',
            )}
            onClick={() => navigate({ to: '/knowledge' })}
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
        {children}
      </div>

      {/* 下区：主题切换 + 设置入口 */}
      <div
        data-testid="sidebar-bottom"
        className="flex flex-none items-center justify-between border-t p-2"
      >
        <ThemeSwitch />
        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          className="text-muted-foreground hover:text-foreground"
          aria-label="设置"
          title="设置"
          aria-current={pathname === '/settings' ? 'page' : undefined}
          onClick={() => navigate({ to: '/settings' })}
        >
          <Settings aria-hidden="true" />
        </Button>
      </div>
    </aside>
  )
}
