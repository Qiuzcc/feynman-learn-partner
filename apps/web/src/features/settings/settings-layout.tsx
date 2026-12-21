import { Link, Outlet, useLocation } from '@tanstack/react-router'

import { PageHeader } from '@/components/workspace/page-header'
import { PanelToggle } from '@/components/workspace/panel-toggle'
import { useDesktopTrafficLightInset } from '@/components/workspace/use-desktop-traffic-light-inset'
import { useWorkspaceLayout } from '@/components/workspace/workspace-context'
import { SettingsTabs, TABS, ADVANCED } from './settings-tabs'

export type SettingsLayoutProps = {
  sidebarCollapsed: boolean
  onToggleSidebar: () => void
}

export function SettingsLayout({
  sidebarCollapsed,
  onToggleSidebar,
}: SettingsLayoutProps) {
  const { pathname } = useLocation()
  const reserveTrafficLights = useDesktopTrafficLightInset(sidebarCollapsed)
  const secondary = ADVANCED.findIndex(tab => tab.to === pathname)
  const activeIndex = Math.max(
    0,
    TABS.findIndex(tab => tab.to === pathname),
  )
  return (
    <section className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="设置"
        subtitle=""
        reserveTrafficLights={reserveTrafficLights}
        leading={
          <PanelToggle
            side="left"
            collapsed={sidebarCollapsed}
            onToggle={onToggleSidebar}
          />
        }
      />
      <SettingsTabs />
      <div
        id={`settings-panel-${activeIndex}`}
        role="tabpanel"
        aria-labelledby={`settings-tab-${activeIndex}`}
        className="min-h-0 flex-1 overflow-y-auto p-7 md:px-[42px] md:py-[34px]"
      >
        {secondary < 0 ? (
          <Outlet />
        ) : (
          <div className="mx-auto max-w-[880px] space-y-5">
            <Link
              to="/settings/ai-services"
              className="text-meta font-medium text-primary"
            >
              ← 返回 AI 服务
            </Link>
            <div>
              <h1 className="text-title font-medium">高级配置</h1>
              <p className="mt-1 text-meta text-muted-foreground">
                添加模型，分别选择搜索和语音的供应商。
              </p>
            </div>
            <SettingsTabs advanced />
            <div
              id={`advanced-panel-${secondary}`}
              aria-labelledby={`advanced-tab-${secondary}`}
              role="region"
              className="@container"
            >
              <Outlet />
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

export function SettingsRouteLayout() {
  const layout = useWorkspaceLayout()
  return (
    <SettingsLayout
      sidebarCollapsed={layout.sidebarCollapsed}
      onToggleSidebar={layout.onToggleSidebar}
    />
  )
}
