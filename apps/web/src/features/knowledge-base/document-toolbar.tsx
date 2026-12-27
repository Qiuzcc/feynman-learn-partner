import { ArrowLeft, Pencil } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { DocumentNameInput } from './document-name-input'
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
  onRename?: (name: string) => void
  renameDisabled?: boolean
  children?: ReactNode
}

export function DocumentToolbar({
  navigation,
  onBack,
  disabled,
  title,
  onRename,
  renameDisabled,
  children,
}: Props) {
  const [renaming, setRenaming] = useState(false)
  return (
    <header
      className={cn(
        'relative flex min-h-[60px] shrink-0 items-center gap-2 border-b pr-3 [-webkit-app-region:drag] @max-[520px]:flex-wrap @max-[520px]:gap-y-1 @max-[520px]:py-2 @max-[361px]:gap-1',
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
      {title && onRename && (
        <div className="flex min-w-0 flex-1 items-center gap-1 text-meta font-medium @max-[520px]:order-last @max-[520px]:basis-full">
          <span
            aria-hidden="true"
            className="text-muted-foreground @max-[520px]:hidden"
          >
            /
          </span>
          {renaming ? (
            <div className="min-w-0 flex-1 [-webkit-app-region:no-drag]">
              <DocumentNameInput
                title={title}
                onFinish={name => {
                  setRenaming(false)
                  if (name) onRename(name)
                }}
              />
            </div>
          ) : (
            <button
              type="button"
              disabled={renameDisabled}
              aria-label={`重命名 ${title}`}
              title={title}
              onClick={() => setRenaming(true)}
              className="group flex h-8 min-w-0 items-center gap-2 rounded-lg px-2 [-webkit-app-region:no-drag] hover:bg-muted focus-visible:outline-ring disabled:opacity-60"
            >
              <span className="truncate">{title}</span>
              <Pencil
                aria-hidden="true"
                className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
              />
            </button>
          )}
        </div>
      )}
      <div className="ml-auto flex shrink-0 items-center gap-2 [-webkit-app-region:no-drag] @max-[361px]:gap-1">
        {children}
      </div>
    </header>
  )
}
