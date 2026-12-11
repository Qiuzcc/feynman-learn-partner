import { Plus } from 'lucide-react'

import { Button } from '@/components/ui/button'

type NewConversationButtonProps = {
  pending: boolean
  onNew: () => void | Promise<void>
}

export function NewConversationButton({
  pending,
  onNew,
}: NewConversationButtonProps) {
  return (
    <Button
      type="button"
      className="w-full justify-start gap-2"
      disabled={pending}
      onClick={() => void onNew()}
    >
      <Plus aria-hidden="true" />
      新建会话
    </Button>
  )
}
