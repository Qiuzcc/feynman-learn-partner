import { ArrowLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { PanelToggle } from '@/components/workspace/panel-toggle'
import { cn } from '@/lib/utils'

export type DocumentNavigation = {
  sidebarCollapsed: boolean
  onToggleSidebar: () => void
  reserveTrafficLights: boolean
}

type Props = {
  navigation: DocumentNavigation
  onBack: () => void
  disabled?: boolean
  title?: string
  children?: ReactNode
}

export function DocumentToolbar({
  navigation,
  onBack,
  disabled,
  title,
  children,
}: Props) {
  return (
    <header
      className={cn(
        'relative flex h-[60px] shrink-0 items-center gap-2 border-b pr-3 [-webkit-app-region:drag] @max-[361px]:gap-1',
        navigation.reserveTrafficLights ? 'pl-20' : 'pl-3',
      )}
    >
      <PanelToggle
        side="left"
        collapsed={navigation.sidebarCollapsed}
        onToggle={navigation.onToggleSidebar}
      />
      <span className="bg-border h-4 w-px shrink-0" />
      <button
        type="button"
        aria-label="返回"
        title="返回知识库"
        disabled={disabled}
        onClick={onBack}
        className="text-muted-foreground hover:bg-muted hover:text-foreground inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-meta disabled:opacity-50 [-webkit-app-region:no-drag]"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        <span className="@max-[480px]:hidden">知识库</span>
      </button>
      <div
        className="min-w-0 flex-1 truncate text-meta font-medium"
        aria-hidden="true"
      >
        {title && (
          <>
            <span className="text-muted-foreground mr-3">/</span>
            {title}
          </>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2 [-webkit-app-region:no-drag] @max-[361px]:gap-1">
        {children}
      </div>
    </header>
  )
}
