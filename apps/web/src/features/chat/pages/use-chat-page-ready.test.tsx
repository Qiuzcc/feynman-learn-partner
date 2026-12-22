import { useRef } from 'react'
import { render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { PageReadyContext } from '@/components/workspace/page-ready'
import { useChatPageReady } from './use-chat-page-ready'

function Probe({
  history = false,
  disabled = false,
  pending = false,
  hidden = false,
  loading = false,
}) {
  const root = useRef<HTMLElement>(null)
  useChatPageReady(root, !pending, history)
  return (
    <main ref={root} hidden={hidden}>
      <div data-slot="aui_composer-shell">
        <textarea disabled={disabled} />
      </div>
      {pending && <div data-slot="aui_thread-history-skeleton" />}
      {history && (
        <div data-last-message>
          {loading ? <i data-async-pending /> : 'history'}
        </div>
      )}
    </main>
  )
}
afterEach(() => vi.unstubAllGlobals())
it('waits for visible loaded history, an enabled composer and a matching page', async () => {
  const ready = vi.fn()
  let reveal: (visible?: boolean) => void = () => {}
  const disconnect = vi.fn()
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(
        private notify: (entries: Partial<IntersectionObserverEntry>[]) => void,
      ) {}
      observe(target: Element) {
        reveal = (isIntersecting = true) =>
          this.notify([{ target, isIntersecting }])
      }
      disconnect = disconnect
    },
  )
  const tree = (props: Parameters<typeof Probe>[0]) => (
    <PageReadyContext.Provider value={ready}>
      <Probe history {...props} />
    </PageReadyContext.Provider>
  )
  const page = render(tree({ pending: true }))
  for (const props of [
    { hidden: true },
    { disabled: true },
    { loading: true },
  ]) {
    page.rerender(tree(props))
    await new Promise(requestAnimationFrame)
    reveal()
    await new Promise(requestAnimationFrame)
    expect(ready).not.toHaveBeenCalled()
  }
  reveal(false)
  page.rerender(tree({}))
  await new Promise(requestAnimationFrame)
  expect(ready).not.toHaveBeenCalled()
  reveal()
  await waitFor(() => expect(ready).toHaveBeenCalledOnce())
  expect(disconnect).toHaveBeenCalled()
})
it('does not require a last row in a new conversation', async () => {
  const ready = vi.fn()
  render(
    <PageReadyContext.Provider value={ready}>
      <Probe />
    </PageReadyContext.Provider>,
  )
  await waitFor(() => expect(ready).toHaveBeenCalledOnce())
})
