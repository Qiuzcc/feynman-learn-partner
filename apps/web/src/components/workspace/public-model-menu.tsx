import { Popover } from '@base-ui/react/popover'
import { Check } from 'lucide-react'
import { ComposerPopover } from '@/components/assistant-ui/elements/composer-popover'
import { ModelTrigger } from '@/components/assistant-ui/elements/pure-composer'
export function PublicModelMenu({ displayName }: { displayName: string }) {
  return (
    <Popover.Root>
      <Popover.Trigger render={<ModelTrigger />}>{displayName}</Popover.Trigger>
      <ComposerPopover
        align="start"
        role="dialog"
        aria-label="公共模型"
        className="w-64"
      >
        <div className="px-1 text-meta text-muted-foreground">公共模型</div>
        <div className="flex items-center justify-between gap-2 px-1 py-3 font-medium text-body">
          <span className="truncate">{displayName}</span>
          <Check className="size-4 text-primary" />
        </div>
        <p className="px-1 text-meta leading-relaxed text-muted-foreground">
          由平台提供，登录后可配置自己的模型。
        </p>
      </ComposerPopover>
    </Popover.Root>
  )
}
