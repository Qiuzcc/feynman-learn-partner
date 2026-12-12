import { Outlet, useLocation } from '@tanstack/react-router'

import { PageHeader } from '@/components/workspace/page-header'
import { PanelToggle } from '@/components/workspace/panel-toggle'
import { useDesktopTrafficLightInset } from '@/components/workspace/use-desktop-traffic-light-inset'
import { useWorkspaceLayout } from '@/components/workspace/workspace-context'
import { SettingsTabs } from './settings-tabs'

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
  const activeIndex = Math.max(
    0,
    [
      '/settings/models',
      '/settings/web-search',
      '/settings/conversation',
      '/settings/appearance',
    ].indexOf(pathname),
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
        <Outlet />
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
