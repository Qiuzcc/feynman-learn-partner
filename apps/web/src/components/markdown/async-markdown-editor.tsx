import { createAsyncView } from '@/components/ui/async-view'
import type { MarkdownEditorProps } from './markdown-editor'

export const { View: AsyncMarkdownEditor, preload: preloadMarkdownEditor } =
  createAsyncView<MarkdownEditorProps>(
    async () => ({
      default: (await import('./markdown-editor')).MarkdownEditor,
    }),
    '文档编辑器',
  )
