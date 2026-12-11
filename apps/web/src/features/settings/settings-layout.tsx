import { Outlet } from '@tanstack/react-router'

import { PageHeader } from '@/components/workspace/page-header'
import { PanelToggle } from '@/components/workspace/panel-toggle'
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
  return (
    <section className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="设置"
        subtitle=""
        leading={
          <PanelToggle
            side="left"
            collapsed={sidebarCollapsed}
            onToggle={onToggleSidebar}
          />
        }
      />
      <SettingsTabs />
      <div className="min-h-0 flex-1 overflow-y-auto p-6">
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
