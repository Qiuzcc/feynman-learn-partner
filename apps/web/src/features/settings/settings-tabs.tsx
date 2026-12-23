import { useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { Link, useLocation } from '@tanstack/react-router'

import { cn } from '@/lib/utils'

import { useAuth } from '@/features/auth/auth-context'
import { useSession } from '@/features/auth/session-provider'

export const ADVANCED = [
  { to: '/settings/models', label: '模型管理' },
  { to: '/settings/web-search', label: 'Web Search' },
  { to: '/settings/speech', label: '语音识别' },
] as const
export const TABS = [
  { to: '/settings/ai-services', label: 'AI 服务' },
  { to: '/settings/account', label: '账户设置' },
  { to: '/settings/conversation', label: '会话配置' },
  { to: '/settings/workflow', label: '工作流' },
  { to: '/settings/appearance', label: '外观' },
] as const

export function SettingsTabs({ advanced = false }: { advanced?: boolean }) {
  const items = advanced ? ADVANCED : TABS
  const prefix = advanced ? 'advanced' : 'settings'
  const { pathname } = useLocation()
  const { state } = useSession()
  const { openAuth } = useAuth()
  const activeIndex = Math.max(
    0,
    items.findIndex(tab => tab.to === pathname),
  )
  const activeTab = useRef<HTMLAnchorElement>(null)
  useLayoutEffect(() => {
    activeTab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeIndex])

  function handleKeyDown(
    event: KeyboardEvent<HTMLAnchorElement>,
    index: number,
  ) {
    let nextIndex: number
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % items.length
    else if (event.key === 'ArrowLeft')
      nextIndex = (index - 1 + items.length) % items.length
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = items.length - 1
    else return
    event.preventDefault()
    const tabs =
      event.currentTarget.parentElement?.querySelectorAll<HTMLAnchorElement>(
        '[role="tab"]',
      )
    tabs?.[nextIndex]?.click()
    window.setTimeout(() => tabs?.[nextIndex]?.focus(), 0)
  }

  return (
    <nav
      aria-label={advanced ? '高级配置标签' : '设置标签'}
      className={cn(
        'shrink-0 border-b',
        !advanced && 'px-4 sm:px-6 md:px-[42px]',
      )}
    >
      <div
        role="tablist"
        aria-label={advanced ? '分项管理' : '设置分类'}
        className="flex gap-6 overflow-x-auto"
      >
        {items.map((tab, index) => {
          const active = index === activeIndex
          return (
            <Link
              key={tab.to}
              ref={active ? activeTab : undefined}
              to={tab.to}
              role="tab"
              id={`${prefix}-tab-${index}`}
              aria-controls={`${prefix}-panel-${index}`}
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onClick={event => {
                if (
                  (state.kind !== 'ready' ||
                    state.scope?.kind === 'anonymous') &&
                  tab.to !== '/settings/appearance'
                ) {
                  event.preventDefault()
                  openAuth(
                    tab.to === '/settings/account'
                      ? 'account'
                      : { path: tab.to },
                  )
                }
              }}
              onKeyDown={event => handleKeyDown(event, index)}
              className={cn(
                'shrink-0 border-b-2 px-1 py-3 text-body transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                active
                  ? 'border-primary text-foreground font-medium'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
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
