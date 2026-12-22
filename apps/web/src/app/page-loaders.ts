import { preloadMarkdownEditor } from '@/components/markdown/async-markdown-editor'
import { createAsyncView } from '@/components/ui/async-view'
import { getCachedSettingsRoute } from '@/features/settings/settings-route-storage'
import type { Scope } from '@/lib/workspace'

export const retellingSession = createAsyncView(
  async () => ({
    default: (await import('./retelling-session-route')).RetellingSessionRoute,
  }),
  '复述',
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
  // 只读详情也用编辑器。与详情页脚本并行下载，失败由编辑区独立重试。
  void preloadMarkdownEditor().catch(() => {})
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

export async function preloadPage(path: string, scope: Scope): Promise<void> {
  if (scope.signal.aborted) return
  if (path === '/' || path.startsWith('/chat/')) return chatPage.preload()
  if (path === '/knowledge') return knowledgePage.preload()
  if (path === '/retellings') return overviewPage.preload()
  if (path === '/settings' || path === '/settings/account') {
    const target =
      path === '/settings/account'
        ? path
        : (getCachedSettingsRoute(scope) ?? '/settings/ai-services')
    await Promise.all([
      settingsLayout.preload(),
      settingsPages[target].preload(),
    ])
  }
}
