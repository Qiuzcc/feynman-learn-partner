import type { UIMessage } from 'ai'
import { useSidebarPages } from './use-sidebar-pages'
import { useMemo, useCallback, useEffect, useRef, useState } from 'react'

import type { ConversationDTO } from '@/lib/http/rpc-types'
import { getConversationTitlePreview } from '@feynman-learn-partner/contracts'
import { getWelcomeSuggestions } from '@/features/chat/conversations/api'

import type { Scope } from '@/lib/workspace'

function firstUserText(message: UIMessage): string | null {
  if (message.role !== 'user') return null
  const text = message.parts
    .filter(part => part.type === 'text')
    .map(part => part.text)
    .join('')
    .trim()
  return text || null
}

const guestSuggestions = [
  '为什么天空是蓝色的？请用生活中的例子解释',
  '大模型的上下文窗口是什么？为什么聊久了会“忘记”前面的内容？',
  '服务端接口为什么要做限流？令牌桶算法是怎么工作的？',
] as const

export function useConversationList(scope: Scope, skipSuggestions: boolean) {
  const sidebar = useSidebarPages(scope)
  const { state, refresh, setConversations, resolve } = sidebar
  const conversations = useMemo(
    () => [...state.byId.values()].map(r => r.conversation),
    [state.byId],
  )
  const resolveConversation = useCallback(
    async (id: string) => (await resolve(id))?.conversation ?? null,
    [resolve],
  )
  const [generatedSuggestions, setWelcomeSuggestions] = useState<
    readonly string[]
  >([])
  const titleRevisionRef = useRef(new Map<string, number>())
  useEffect(() => {
    if (scope.kind === 'anonymous' || scope.signal.aborted || skipSuggestions)
      return
    const controller = new AbortController()
    // POST 可能触发模型生成，先让同一轮的清理取消尚未发出的请求。
    queueMicrotask(() => {
      if (controller.signal.aborted || scope.signal.aborted) return
      void getWelcomeSuggestions(scope, { signal: controller.signal })
        .then(result => {
          if (!scope.signal.aborted && !controller.signal.aborted)
            setWelcomeSuggestions(result)
        })
        .catch(() => {})
    })
    return () => controller.abort()
  }, [scope, skipSuggestions])

  const upsert = useCallback(
    (conversation: ConversationDTO) => {
      setConversations(current => {
        const exists = current.some(item => item.id === conversation.id)
        return exists
          ? current.map(item =>
              item.id === conversation.id ? conversation : item,
            )
          : [conversation, ...current]
      })
    },
    [setConversations],
  )
  const nextTitleRevision = useCallback((threadId: string) => {
    const revision = (titleRevisionRef.current.get(threadId) ?? 0) + 1
    titleRevisionRef.current.set(threadId, revision)

    return revision
  }, [])
  const isCurrentTitleRevision = useCallback(
    (id: string, revision: number) =>
      titleRevisionRef.current.get(id) === revision,
    [],
  )
  const previewTitle = useCallback(
    (threadId: string, message: UIMessage) => {
      const text = firstUserText(message)
      if (!text) return
      const title = getConversationTitlePreview(text)
      if (!title) return

      setConversations(current =>
        current.map(item =>
          item.id === threadId && item.titleKind === 'none'
            ? { ...item, title, titleKind: 'preview' }
            : item,
        ),
      )
    },
    [setConversations],
  )

  const applyGeneratedTitle = useCallback(
    (threadId: string, title: string) => {
      if (!title) return
      nextTitleRevision(threadId)
      setConversations(current =>
        current.map(item =>
          item.id === threadId
            ? { ...item, title, titleKind: 'generated' }
            : item,
        ),
      )
    },
    [nextTitleRevision, setConversations],
  )
  return {
    conversations,
    sidebar,
    resolveConversation,
    setConversations,
    welcomeSuggestions:
      scope.kind === 'anonymous' ? guestSuggestions : generatedSuggestions,
    refresh,
    upsert,
    nextTitleRevision,
    isCurrentTitleRevision,
    previewTitle,
    applyGeneratedTitle,
  }
}
