import {
  LoadError,
  DelayedLoading,
  LoadingState,
} from '@/components/ui/feedback'
import { useConversations } from '@/features/chat/conversations/conversations-context'

/** 首屏解析中的 `/` 路由；首屏加载失败时错误必须可见，不能停在永久空白。 */
export function LandingPage() {
  const error = useConversations(state => state.error)
  const retry = useConversations(state => state.retryNavigation)
  return (
    <main className="flex h-full overflow-auto">
      {error ? (
        <LoadError title="会话加载失败" detail={error} retry={retry} />
      ) : (
        <DelayedLoading>
          <LoadingState>正在准备会话…</LoadingState>
        </DelayedLoading>
      )}
    </main>
  )
}
