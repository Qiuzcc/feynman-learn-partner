import { vi, it, expect, beforeEach } from 'vitest'
import { createDiagramRuntime } from './runtime'
import { renderDiagram } from './engine'
const store = vi.hoisted(() => ({
  read: vi.fn(),
  write: vi.fn(),
  remove: vi.fn(),
  close: vi.fn(),
}))
vi.mock('@/lib/storage/mermaid-store', () => ({
  openMermaidStore: () => store,
}))
vi.mock('./engine', () => ({ renderDiagram: vi.fn() }))
const input = { source: 'graph TD; A-->B', theme: 'dark' } as const
const value = {
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path/></svg>',
  width: 20,
  height: 20,
}
let origin: string
const create = (
  controller = new AbortController(),
  userId = 'user',
  service = origin,
) =>
  createDiagramRuntime({
    origin: service,
    userId,
    kind: 'member' as const,
    epoch: 1,
    signal: controller.signal,
  })
beforeEach(({ task }) => {
  origin = task.id
  vi.clearAllMocks()
  store.read.mockResolvedValue(null)
  vi.mocked(renderDiagram).mockResolvedValue(value)
})
it('shares one read and render, skips a released consumer and reuses memory', async () => {
  const runtime = create(),
    first = vi.fn(),
    second = vi.fn()
  const a = runtime.subscribe(input, first),
    b = runtime.subscribe(input, second)
  a.update('visible', true)
  b.update('visible', true)
  await vi.waitFor(() => expect(store.read).toHaveBeenCalledTimes(1))
  expect(renderDiagram).not.toHaveBeenCalled()
  a.release()
  b.update('visible', false)
  await vi.waitFor(() => expect(second).toHaveBeenCalledWith(value))
  expect(first).not.toHaveBeenCalled()
  expect(runtime.peek(input)).toEqual(value)
  expect(renderDiagram).toHaveBeenCalledTimes(1)
  expect(store.write).toHaveBeenCalledOnce()
  runtime.dispose()
})
it('delivers disk hits during scrolling without rendering', async () => {
  store.read.mockResolvedValue(value)
  const notify = vi.fn(),
    runtime = create()
  runtime.subscribe(input, notify).update('near', true)
  await vi.waitFor(() => expect(notify).toHaveBeenCalledOnce())
  expect(renderDiagram).not.toHaveBeenCalled()
  runtime.dispose()
})
it('drops cancelled, stale and aborted tasks and recovers after failures', async () => {
  const control = new AbortController(),
    runtime = create(control),
    notify = vi.fn()
  const a = runtime.subscribe(input, notify)
  a.update('near', false)
  a.release()
  const pending = Promise.withResolvers<typeof value>()
  vi.mocked(renderDiagram).mockReturnValueOnce(pending.promise)
  runtime.subscribe(input, notify).update('active', true)
  await vi.waitFor(() => expect(renderDiagram).toHaveBeenCalledOnce())
  control.abort()
  pending.resolve(value)
  await new Promise(r => setTimeout(r, 15))
  expect(notify).not.toHaveBeenCalled()
  expect(store.write).not.toHaveBeenCalled()
  const next = create(new AbortController(), 'B')
  expect(next.peek(input)).toBeUndefined()
  next.dispose()
})
it('serializes work across scopes and allows retry after corrupt data or errors', async () => {
  store.read.mockResolvedValue({ ...value, svg: 'invalid' })
  const a = create(),
    b = create(new AbortController(), 'user', 'other service'),
    notify = vi.fn()
  const pending = Promise.withResolvers<typeof value>()
  vi.mocked(renderDiagram).mockReturnValueOnce(pending.promise)
  a.subscribe(input, notify).update('visible', false)
  await vi.waitFor(() => expect(renderDiagram).toHaveBeenCalledOnce())
  b.subscribe(input, notify).update('active', false)
  await new Promise(r => setTimeout(r, 20))
  expect(renderDiagram).toHaveBeenCalledOnce()
  pending.reject(Error('failed'))
  await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(2))
  expect(store.remove).toHaveBeenCalled()
  expect(a.peek(input)).toBeUndefined()
  a.subscribe(input, notify).update('visible', false)
  await vi.waitFor(() => expect(a.peek(input)).toEqual(value))
  a.dispose()
  b.dispose()
})
it('lets visible tasks pass idle work and rechecks cancelled near tasks', async () => {
  let idle: () => void = () => {}
  vi.stubGlobal('requestIdleCallback', (fn: () => void) => {
    idle = fn
    return 3
  })
  vi.stubGlobal('cancelIdleCallback', vi.fn())
  const runtime = create()
  try {
    const nearby = runtime.subscribe(input, vi.fn())
    nearby.update('near', false)
    await vi.waitFor(() => expect(store.read).toHaveBeenCalledOnce())
    const next = { ...input, source: 'visible' }
    runtime.subscribe(next, vi.fn()).update('visible', false)
    await vi.waitFor(() => expect(renderDiagram).toHaveBeenCalledWith(next))
    nearby.release()
    idle()
    await new Promise(resolve => setTimeout(resolve, 5))
    expect(renderDiagram).toHaveBeenCalledTimes(1)
  } finally {
    runtime.dispose()
    vi.unstubAllGlobals()
  }
})

it('retains completed results across sign-out but isolates other services and stale callbacks', async () => {
  const old = new AbortController()
  const first = create(old, 'A')
  const notify = vi.fn()
  first.subscribe(input, notify).update('visible', false)
  await vi.waitFor(() => expect(notify).toHaveBeenCalledWith(value))
  old.abort()
  first.dispose()

  const second = create(new AbortController(), 'B')
  expect(first.peek(input)).toBeUndefined()
  expect(second.peek(input)).toEqual(value)
  const hit = vi.fn()
  second.subscribe(input, hit).update('visible', false)
  expect(hit).toHaveBeenCalledWith(value)
  expect(store.read).toHaveBeenCalledOnce()
  expect(renderDiagram).toHaveBeenCalledOnce()
  expect(second.peek({ ...input, theme: 'light' })).toBeUndefined()
  expect(second.peek({ ...input, source: 'another' })).toBeUndefined()
  const other = create(new AbortController(), 'B', 'another service')
  expect(other.peek(input)).toBeUndefined()
  first.invalidate(input)
  expect(second.peek(input)).toEqual(value)
  second.dispose()
  other.dispose()
})
