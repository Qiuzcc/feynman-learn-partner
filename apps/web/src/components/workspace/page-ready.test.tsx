import { render, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { PageReadyContext, usePageReady } from './page-ready'

function Probe({ ready }: { ready: boolean }) {
  usePageReady(ready)
  return null
}
it('drops scheduled signals on navigation, loss of readiness and unmount', async () => {
  const stale = vi.fn(),
    current = vi.fn()
  const tree = (ready: boolean, report: () => void) => (
    <PageReadyContext.Provider value={report}>
      <Probe ready={ready} />
    </PageReadyContext.Provider>
  )
  const page = render(tree(true, stale))
  page.rerender(tree(false, stale))
  page.rerender(tree(true, stale))
  page.rerender(tree(true, current))
  await waitFor(() => expect(current).toHaveBeenCalledOnce())
  page.rerender(tree(true, stale))
  page.unmount()
  await new Promise(requestAnimationFrame)
  expect(stale).not.toHaveBeenCalled()
})
