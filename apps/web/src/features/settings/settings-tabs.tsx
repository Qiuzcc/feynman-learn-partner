import { Link, useLocation } from '@tanstack/react-router'

import { cn } from '@/lib/utils'

const TABS = [
  { to: '/settings/models', label: '模型管理' },
  { to: '/settings/web-search', label: 'Web Search' },
  { to: '/settings/conversation', label: '会话配置' },
] as const

export function SettingsTabs() {
  const { pathname } = useLocation()

  return (
    <nav
      aria-label="设置标签"
      className="border-b px-4"
    >
      <div className="flex gap-6 overflow-x-auto">
        {TABS.map(tab => {
          const active = pathname === tab.to
          return (
            <Link
              key={tab.to}
              to={tab.to}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'shrink-0 border-b-2 px-1 py-3 text-sm transition-colors',
                active
                  ? 'border-primary text-foreground font-medium'
                  : 'text-muted-foreground hover:text-foreground border-transparent',
              )}
            >
              {tab.label}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
