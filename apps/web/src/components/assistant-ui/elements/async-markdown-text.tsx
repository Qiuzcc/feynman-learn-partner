import { createAsyncView } from '@/components/ui/async-view'

export const { View: AsyncMarkdownText } = createAsyncView(
  async () => ({ default: (await import('./markdown-text')).MarkdownText }),
  '消息内容',
)
