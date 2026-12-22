import { expect, it, vi } from 'vitest'
import { testScope } from '@/test/scope'
import {
  preloadPage,
  settingsLayout,
  settingsPages,
  overviewPage,
  knowledgePage,
} from './page-loaders'
import { rememberSettingsRoute } from '@/features/settings/settings-route-storage'

it('warms the actual settings target, never unrelated pages', async () => {
  const layout = vi.spyOn(settingsLayout, 'preload').mockResolvedValue()
  const ai = vi
    .spyOn(settingsPages['/settings/ai-services'], 'preload')
    .mockResolvedValue()
  const speech = vi
    .spyOn(settingsPages['/settings/speech'], 'preload')
    .mockResolvedValue()
  const overview = vi.spyOn(overviewPage, 'preload').mockResolvedValue()
  await preloadPage('/settings', testScope)
  expect(ai).toHaveBeenCalledOnce()
  rememberSettingsRoute(testScope, '/settings/speech')
  await preloadPage('/settings', testScope)
  expect(layout).toHaveBeenCalledTimes(2)
  expect(speech).toHaveBeenCalledOnce()
  expect(ai).toHaveBeenCalledOnce()
  expect(overview).not.toHaveBeenCalled()
})
it('ignores unavailable or unknown destinations', async () => {
  const load = vi.spyOn(knowledgePage, 'preload').mockResolvedValue()
  await preloadPage('/knowledge', { ...testScope, signal: AbortSignal.abort() })
  await preloadPage('/unknown', testScope)
  expect(load).not.toHaveBeenCalled()
  await preloadPage('/knowledge', testScope)
  expect(load).toHaveBeenCalledOnce()
})

it('starts loading the editor together with document page code', async () => {
  const editor = await import('@/components/markdown/async-markdown-editor')
  const load = vi.spyOn(editor, 'preloadMarkdownEditor').mockResolvedValue()
  const { documentPage } = await import('./page-loaders')
  await documentPage.preload()
  expect(load).toHaveBeenCalledOnce()
})
