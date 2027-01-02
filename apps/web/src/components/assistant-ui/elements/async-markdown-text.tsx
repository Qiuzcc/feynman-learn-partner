import { createAsyncView } from '@/components/ui/async-view'

export const { View: AsyncMarkdownText, preload: preloadMarkdownText } =
  createAsyncView(
    async () => ({ default: (await import('./markdown-text')).MarkdownText }),
    '消息内容',
    'compact',
  )
