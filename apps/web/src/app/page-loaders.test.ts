import { expect, it, vi } from 'vitest'
import * as editor from '@/components/markdown/async-markdown-editor'
import { preloadMarkdownText } from '@/components/assistant-ui/elements/async-markdown-text'
import { preloadMermaid } from '@/components/markdown/mermaid/load-mermaid'
import {
  getIdleLoaders,
  chatPage,
  conversationList,
  knowledgePage,
  documentPage,
  overviewPage,
  retellingSession,
  settingsLayout,
  settingsPages,
} from './page-loaders'

it('collects all code-only entry points without starting them', () => {
  const loaders = getIdleLoaders()
  expect(new Set(loaders).size).toBe(18)
  expect(loaders).toEqual([
    chatPage.preload,
    conversationList.preload,
    preloadMarkdownText,
    knowledgePage.preload,
    documentPage.preload,
    editor.preloadMarkdownEditor,
    overviewPage.preload,
    retellingSession.preload,
    settingsLayout.preload,
    ...Object.values(settingsPages).map(page => page.preload),
    preloadMermaid,
  ])
})
it('keeps the editor separate when preparing a document in the background', async () => {
  const load = vi.spyOn(editor, 'preloadMarkdownEditor').mockResolvedValue()
  await documentPage.preload()
  expect(load).not.toHaveBeenCalled()
})
