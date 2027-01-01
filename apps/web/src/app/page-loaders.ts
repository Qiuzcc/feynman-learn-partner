import { preloadMarkdownEditor } from '@/components/markdown/async-markdown-editor'
import { createAsyncView } from '@/components/ui/async-view'
import { preloadMarkdownText } from '@/components/assistant-ui/elements/async-markdown-text'
import { preloadMermaid } from '@/components/markdown/mermaid/load-mermaid'

export const conversationList = createAsyncView(
  async () => ({
    default: (await import('@/features/chat/components/conversation-list'))
      .ConversationList,
  }),
  '会话列表',
  'compact',
)

export const retellingSession = createAsyncView(
  async () => ({
    default: (await import('./retelling-session-route')).RetellingSessionRoute,
  }),
  '复述',
  'startup',
)
export const chatPage = createAsyncView(
  async () => ({
    default: (await import('@/features/chat/pages/chat-page')).ChatPage,
  }),
  '聊天',
)
export const knowledgePage = createAsyncView(
  async () => ({
    default: (await import('@/features/knowledge-base/knowledge-page'))
      .KnowledgePage,
  }),
  '知识库',
)
export const documentPage = createAsyncView(async () => {
  return {
    default: (await import('@/features/knowledge-base/document-page'))
      .DocumentPage,
  }
}, '文档')
export const overviewPage = createAsyncView(
  async () => ({
    default: (await import('@/features/retelling/overview-page')).OverviewPage,
  }),
  '学习概览',
)
export const settingsLayout = createAsyncView(
  async () => ({
    default: (await import('@/features/settings/settings-layout'))
      .SettingsRouteLayout,
  }),
  '设置',
)
export const settingsPages = {
  '/settings/account': createAsyncView(
    async () => ({
      default: (await import('@/features/settings/account/account-settings'))
        .AccountSettings,
    }),
    '设置',
  ),
  '/settings/ai-services': createAsyncView(
    async () => ({
      default: (await import('@/features/settings/ai-services')).AiServices,
    }),
    '设置',
  ),
  '/settings/appearance': createAsyncView(
    async () => ({
      default: (await import('@/features/settings/appearance-settings'))
        .AppearanceSettings,
    }),
    '设置',
  ),
  '/settings/conversation': createAsyncView(
    async () => ({
      default: (await import('@/features/settings/conversation-settings'))
        .ConversationSettings,
    }),
    '设置',
  ),
  '/settings/models': createAsyncView(
    async () => ({
      default: (await import('@/features/settings/models/model-settings'))
        .ModelSettings,
    }),
    '设置',
  ),
  '/settings/speech': createAsyncView(
    async () => ({
      default: (await import('@/features/settings/speech-settings'))
        .SpeechSettings,
    }),
    '设置',
  ),
  '/settings/web-search': createAsyncView(
    async () => ({
      default: (await import('@/features/settings/web-search-settings'))
        .WebSearchSettings,
    }),
    '设置',
  ),
  '/settings/workflow': createAsyncView(
    async () => ({
      default: (await import('@/features/settings/workflow-settings'))
        .WorkflowSettings,
    }),
    '设置',
  ),
}

// 仅收集应用层入口，页面自己决定何时挂载和请求数据。
export function getIdleLoaders(): ReadonlyArray<() => Promise<void>> {
  return [
    chatPage.preload,
    conversationList.preload,
    preloadMarkdownText,
    knowledgePage.preload,
    documentPage.preload,
    preloadMarkdownEditor,
    overviewPage.preload,
    retellingSession.preload,
    settingsLayout.preload,
    ...Object.values(settingsPages).map(page => page.preload),
    preloadMermaid,
  ]
}
