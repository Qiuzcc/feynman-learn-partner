import { useConversations } from '@/features/chat/conversations/conversations-context'

/** 首屏解析中的 `/` 路由；首屏加载失败时错误必须可见，不能停在永久空白。 */
export function LandingPage() {
  const error = useConversations(state => state.error)
  if (error) {
    return (
      <main className="flex h-full items-start justify-center p-4">
        <div
          role="alert"
          className="bg-destructive/10 text-destructive rounded-md border p-3 text-meta"
        >
          {error}
        </div>
      </main>
    )
  }
  return <main className="h-full" aria-busy="true" />
}
