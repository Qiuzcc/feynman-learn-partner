import { withWorkspaceScope } from '@/test/workspace-scope'
import { act, render, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DocumentPage } from '../knowledge-base/document-page'
import {
  KnowledgeDocProvider,
  useKnowledgeDocContext,
} from './knowledge-doc-context'

let controller: AbortController
let scope: {
  kind: 'member'
  origin: string
  userId: string
  epoch: number
  signal: AbortSignal
}
const navigate = vi.fn()
const visibleDocuments: unknown[] = []
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }))
vi.mock('../knowledge-base/document-editor', () => ({
  DocumentEditor: ({ document }: { document: unknown }) => {
    visibleDocuments.push(document)
    return null
  },
}))

beforeEach(() => {
  vi.useFakeTimers()
  controller = new AbortController()
  scope = {
    origin: location.origin,
    userId: 'A',
    kind: 'member' as const,
    epoch: 1,
    signal: controller.signal,
  }
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const run = { runId: 'r', threadId: 't', stage: 'outline', status: 'running' }
function mount(onOpenPanel = vi.fn()) {
  return renderHook(useKnowledgeDocContext, {
    wrapper: ({ children }) => (
      <TestWorkspace>
        <KnowledgeDocProvider threadId="t" onOpenPanel={onOpenPanel}>
          {children}
        </KnowledgeDocProvider>
      </TestWorkspace>
    ),
  })
}
async function advance(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

it('recovers by reading existing runs, stops polling on exit and never recreates a deleted run', async () => {
  const createRun = vi.fn()
  const poll = vi.fn()
  let deleted = false
  const transport = vi.fn(async (url: string, init: RequestInit) => {
    if (init.method === 'POST') createRun()
    if (url.includes('/runs/r')) poll()
    return Response.json({ runs: deleted ? [] : [run], run })
  })
  vi.stubGlobal('fetch', transport)
  const first = mount()
  await advance()
  expect(first.result.current.run?.runId).toBe('r')
  await act(() => first.result.current.startOrOpen())
  await advance(1500)
  expect(poll).toHaveBeenCalledTimes(1)
  controller.abort()
  await advance(3000)
  expect(poll).toHaveBeenCalledTimes(1)
  first.unmount()
  deleted = true
  scope = { ...scope, epoch: 2, signal: new AbortController().signal }
  const restored = mount()
  await advance()
  expect(restored.result.current.runs).toEqual([])
  expect(createRun).not.toHaveBeenCalled()
  expect(transport.mock.calls[0][0]).toBe(
    `${location.origin}/knowledge-docs/runs?threadId=t`,
  )
  expect(
    new Headers(transport.mock.calls[0][1].headers).get('X-Expected-User-Id'),
  ).toBe('A')
})

it('ignores a late empty refresh after exit instead of starting or opening a run', async () => {
  const open = vi.fn()
  const createRun = vi.fn()
  let finish!: (response: Response) => void
  const pending = new Promise<Response>(resolve => {
    finish = resolve
  })
  const refresh = vi.fn(() => pending)
  let refreshing = false
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    if (init.method === 'POST') createRun()
    return refreshing ? refresh() : Response.json({ runs: [run] })
  })
  const { result } = mount(open)
  await advance()
  expect(result.current.run?.runId).toBe('r')
  refreshing = true
  await act(async () => {
    const action = result.current.startOrOpen()
    controller.abort()
    finish(Response.json({ runs: [] }))
    await action
  })
  expect(createRun).not.toHaveBeenCalled()
  expect(refresh).toHaveBeenCalledOnce()
  expect(open).not.toHaveBeenCalled()
})

it('does not flush a pending draft after workspace exit', async () => {
  const saveAfterExit = vi.fn()
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    if (init.method === 'PATCH') saveAfterExit()
    return Response.json({ runs: [{ ...run, status: 'suspended' }] })
  })
  const { result } = mount()
  await advance()
  act(() => result.current.setEditorContent('private'))
  expect(result.current.editorDraft?.content).toBe('private')
  act(() => controller.abort())
  expect(result.current.editorDraft).toBeNull()
  await advance(1000)
  expect(saveAfterExit).not.toHaveBeenCalled()
})

it('replaces an inaccessible deep link without revealing the previously visited document', async () => {
  const documentA = { id: 'a', content: 'private' }
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ document: documentA }))
      .mockResolvedValueOnce(new Response(null, { status: 404 })),
  )
  const page = (
    <DocumentPage documentId="a" sidebarCollapsed onToggleSidebar={vi.fn()} />
  )
  const view = render(page, { wrapper: TestWorkspace })
  await advance()
  expect(visibleDocuments).toContainEqual(documentA)
  visibleDocuments.length = 0
  controller.abort()
  scope = {
    ...scope,
    userId: 'B',
    epoch: 2,
    signal: new AbortController().signal,
  }
  view.rerender(
    <DocumentPage documentId="a" sidebarCollapsed onToggleSidebar={vi.fn()} />,
  )
  await advance()
  expect(visibleDocuments).not.toContainEqual(documentA)
  expect(navigate).toHaveBeenCalledWith({ to: '/knowledge', replace: true })
})

const TestWorkspace = withWorkspaceScope(() => scope)

it.each([
  ['running', 1500],
  ['suspended', 5000],
] as const)(
  'keeps one poll for %s and stops on exit',
  async (status, interval) => {
    const pending = Promise.withResolvers<Response>()
    const poll = vi.fn(() => pending.promise)
    const write = vi.fn()
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (init.method !== 'GET') write()
      return url.includes('/runs/r')
        ? poll()
        : Response.json({ runs: [{ ...run, status }] })
    })
    mount()
    await advance()
    await advance(interval - 1)
    expect(poll).not.toHaveBeenCalled()
    await advance(1)
    expect(poll).toHaveBeenCalledOnce()
    await advance(interval * 2)
    expect(poll).toHaveBeenCalledOnce()
    controller.abort()
    pending.resolve(Response.json({ run }))
    await advance(interval * 2)
    expect(poll).toHaveBeenCalledOnce()
    expect(write).not.toHaveBeenCalled()
  },
)
