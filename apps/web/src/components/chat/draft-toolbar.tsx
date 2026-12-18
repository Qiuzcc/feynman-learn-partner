import { PanelToggle } from '@/components/workspace/panel-toggle'
import { cn } from '@/lib/utils'

export function DraftToolbar({
  sidebarCollapsed,
  onToggleSidebar,
  reserveTrafficLights,
}: {
  sidebarCollapsed: boolean
  onToggleSidebar: () => void
  reserveTrafficLights: boolean
}) {
  return (
    <>
      {/* 草稿态无列头：透明拖拽条承接窗口拖拽，开关悬浮左上角。 */}
      <div
        data-testid="draft-drag-region"
        aria-hidden
        className="absolute inset-x-0 top-0 z-10 h-10 [-webkit-app-region:drag]"
      />
      <div
        data-testid="draft-toolbar"
        data-traffic-inset={reserveTrafficLights}
        className={cn(
          'absolute top-2.5 z-20',
          reserveTrafficLights ? 'left-20' : 'left-2.5',
        )}
      >
        <PanelToggle
          side="left"
          collapsed={sidebarCollapsed}
          onToggle={onToggleSidebar}
        />
      </div>
    </>
  )
}
