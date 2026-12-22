import { StrictMode, useContext, useEffect } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import { it, vi, expect, afterEach } from 'vitest'
import { testScope } from '@/test/scope'
import { renderWithProbeRouter } from '@/test/router'
import { PageReadyContext } from '@/components/workspace/page-ready'
import { createAsyncView } from '@/components/ui/async-view'
import * as pages from '../page-loaders'
import { WorkspacePreload } from './workspace-preload'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('accepts only the current route and session, pausing without remounting children', async () => {
  const load = vi.fn(async () => {})
  vi.spyOn(pages, 'getIdleLoaders').mockReturnValue([load])
  const idle = vi.fn(() => 1)
  const cancel = vi.fn()
  vi.stubGlobal('requestIdleCallback', idle)
  vi.stubGlobal('cancelIdleCallback', cancel)
  let report: (() => void) | null = null
  function Probe() {
    const ready = useContext(PageReadyContext)
    useEffect(() => {
      report = ready
    }, [ready])
    return <input defaultValue="draft" />
  }
  const ui = (masked = false, scope = testScope) => (
    <StrictMode>
      <WorkspacePreload scope={scope} masked={masked}>
        <Probe />
      </WorkspacePreload>
    </StrictMode>
  )
  const view = await renderWithProbeRouter(ui(true))
  const input = screen.getByRole('textbox')
  expect(report).toBeNull()
  view.rerenderUi(ui())
  const getReport = () => {
    if (!report) throw Error('missing receiver')
    return report
  }
  const stale = getReport()
  await act(() => view.router.navigate({ to: '/knowledge' }))
  act(stale)
  expect(idle).not.toHaveBeenCalled()
  const ready = getReport()
  act(ready)
  expect(idle).toHaveBeenCalledOnce()
  view.rerenderUi(ui(true))
  expect(cancel).toHaveBeenCalledOnce()
  view.rerenderUi(ui())
  expect(idle).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('textbox')).toBe(input)
  const next = new AbortController()
  view.rerenderUi(ui(false, { ...testScope, epoch: 2, signal: next.signal }))
  act(ready)
  expect(idle).toHaveBeenCalledTimes(2)
  act(getReport())
  expect(idle).toHaveBeenCalledTimes(3)
  next.abort()
  expect(cancel).toHaveBeenCalledTimes(3)
  expect(load).not.toHaveBeenCalled()
})

it('allows a foreground jump and shares both queued and pending imports', async () => {
  const callbacks: IdleRequestCallback[] = []
  vi.stubGlobal('requestIdleCallback', (run: IdleRequestCallback) =>
    callbacks.push(run),
  )
  vi.stubGlobal('cancelIdleCallback', vi.fn())
  const page = vi.fn(() => <input />)
  const deferred = Promise.withResolvers<{ default: typeof page }>()
  const first = vi.fn(() => deferred.promise)
  const last = vi.fn(async () => ({ default: page }))
  const a = createAsyncView(first, 'a'),
    b = createAsyncView(last, 'b')
  vi.spyOn(pages, 'getIdleLoaders').mockReturnValue([
    a.preload,
    async () => {},
    b.preload,
  ])
  function Signal() {
    const ready = useContext(PageReadyContext)
    useEffect(() => {
      ready?.()
    }, [ready])
    return null
  }
  await renderWithProbeRouter(
    <WorkspacePreload scope={testScope} masked={false}>
      <Signal />
    </WorkspacePreload>,
  )
  const run = () =>
    callbacks.shift()!({ didTimeout: false, timeRemaining: () => 10 })
  run()
  await waitFor(() => expect(first).toHaveBeenCalledOnce())
  expect(page).not.toHaveBeenCalled()
  expect(last).not.toHaveBeenCalled()
  render(
    <>
      <a.View />
      <b.View />
    </>,
  )
  await screen.findByRole('textbox')
  expect(last).toHaveBeenCalledOnce()
  deferred.resolve({ default: page })
  await waitFor(() => expect(screen.getAllByRole('textbox')).toHaveLength(2))
  run()
  await b.preload()
  expect(first).toHaveBeenCalledOnce()
  expect(last).toHaveBeenCalledOnce()
})
