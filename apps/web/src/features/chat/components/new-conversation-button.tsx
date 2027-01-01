import { MessageCircle } from 'lucide-react'

import { Button } from '@/components/ui/button'

type NewConversationButtonProps = {
  disabled: boolean
  onNew: () => void | Promise<void>
}

export function NewConversationButton({
  disabled,
  onNew,
}: NewConversationButtonProps) {
  return (
    <Button
      type="button"
      variant="ghost"
      className="hover:bg-accent w-full justify-start gap-2 border-0 px-2 py-1.5 text-body font-normal text-foreground hover:text-foreground disabled:opacity-50"
      disabled={disabled}
      onClick={() => void onNew()}
    >
      <MessageCircle aria-hidden="true" className="size-4" />
      新建会话
    </Button>
  )
}
