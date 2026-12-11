import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from 'react'

import { KnowledgeDocProvider } from '@/features/knowledge-doc/knowledge-doc-context'
import { DRAFT_THREAD_ID, useConversations } from './conversations-provider'

const KnowledgeDocPanelRequestContext = createContext(0)

export function KnowledgeDocBridge({ children }: { children: ReactNode }) {
  const { resourceId, loadedThreadId } = useConversations()
  const [panelRequest, setPanelRequest] = useState(0)
  const onOpenPanel = useCallback(() => setPanelRequest(value => value + 1), [])

  return (
    <KnowledgeDocProvider
      resourceId={resourceId ?? ''}
      threadId={
        loadedThreadId === DRAFT_THREAD_ID ? null : loadedThreadId
      }
      onOpenPanel={onOpenPanel}
    >
      <KnowledgeDocPanelRequestContext.Provider value={panelRequest}>
        {children}
      </KnowledgeDocPanelRequestContext.Provider>
    </KnowledgeDocProvider>
  )
}

export function useKnowledgeDocPanelRequest() {
  return useContext(KnowledgeDocPanelRequestContext)
}
