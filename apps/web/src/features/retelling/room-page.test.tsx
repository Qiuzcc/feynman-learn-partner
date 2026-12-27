import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { SessionView, StreamEvent } from '@feynman-learn-partner/contracts'
import type { PatchRetellingInput } from '@/lib/http/rpc-types'
import { testScope } from '@/test/scope'
import { withWorkspaceScope } from '@/test/workspace-scope'
import { RoomPage } from './room-page'
import { useRetelling } from './use-retelling'
import { connectStream } from './stream'
import { ClientContext, type RecordingTrace } from '@/lib/telemetry'
import { startCapture, MicrophoneError } from './audio/capture'

vi.mock('./stream')
vi.mock('./audio/capture', async importOriginal => ({
  ...(await importOriginal<typeof import('./audio/capture')>()),
  startCapture: vi.fn(),
}))
afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

const first = { id: 'p1', text: '不能发送', durationMs: 2300 }
function setup(initial: Partial<SessionView> = {}) {
  let server: SessionView = {
    id: 's',
    title: '合成文档',
    mode: 'closed',
    documentId: 'd',
    markdown:
      '## 标题\n正文\n\n```\n# 非标题\n```\n\n<img src="https://bad.invalid">',
    revision: 3,
    streamState: 'idle',
    transcriptVersion: 0,
    segments: [],
    reports: [],
    status: 'draft',
    contentVersion: 'v',
    memoryStatus: null,
    finalReportId: null,
    finishedAt: null,
    ...initial,
  }
  const controller = new AbortController()
  const wrapper = withWorkspaceScope({
    ...testScope,
    signal: controller.signal,
  })
  const patch = vi.fn(async (input: PatchRetellingInput) => {
    if (input.revision !== server.revision)
      return new Response(null, { status: 409 })
    server = {
      ...server,
      mode: input.mode ?? server.mode,
      revision: server.revision + 1,
      transcriptVersion: server.transcriptVersion + (input.edits ? 1 : 0),
      segments: server.segments.map(s => ({
        ...s,
        text: input.edits?.find(e => e.segmentId === s.id)?.text ?? s.text,
      })),
    }
    return Response.json(server)
  })
  const load = vi.fn(() => Response.json(server))
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!url.endsWith('/retellings/s')) return Response.json({})
    return init.method === 'PATCH'
      ? patch(JSON.parse(String(init.body)))
      : load()
  })
  const interrupted = Promise.withResolvers<Error | undefined>()
  const order: string[] = []
  const abort = vi.fn()
  const send = vi.fn(() => order.push('frame'))
  const flush = vi.fn(async () => {
    vi.mocked(startCapture).mock.calls.at(-1)![0](new ArrayBuffer(6))
    interrupted.resolve(undefined)
  })
  vi.mocked(startCapture).mockResolvedValue({
    stop: flush,
    interrupted: interrupted.promise,
  })
  const emit = (event: StreamEvent) =>
    act(() => vi.mocked(connectStream).mock.calls.at(-1)![3](event))
  const stop = vi.fn(async (reason: 'pause' | 'segment') => {
    order.push('stop')
    server = { ...server, streamState: reason, revision: server.revision + 1 }
    return server
  })
  vi.mocked(connectStream).mockImplementation(async (_scope, session) => {
    server = {
      ...server,
      streamState: 'recording',
      revision: session.revision + 1,
    }
    return { send, abort, stop }
  })
  function confirm() {
    server = { ...server, segments: [first], transcriptVersion: 1 }
    const event = {
      type: 'confirmed',
      segment: first,
      revision: server.revision,
      transcriptVersion: 1,
    } as const
    emit(event)
    emit(event)
  }
  const leave = vi.fn()
  function TestRoom() {
    return <RoomPage room={useRetelling('s')} onBack={leave} />
  }
  function mount(trace?: RecordingTrace) {
    return render(
      <ClientContext.Provider
        value={{ reportError: vi.fn(), beginRecording: () => trace }}
      >
        <TestRoom />
      </ClientContext.Provider>,
      { wrapper },
    )
  }
  async function record(trace?: RecordingTrace) {
    mount(trace)
    fireEvent.click(await screen.findByRole('button', { name: '开始录音' }))
    await screen.findByRole('button', { name: '暂停' })
  }
  return {
    controller,
    order,
    patch,
    load,
    interrupted,
    flush,
    abort,
    emit,
    confirm,
    wrapper,
    mount,
    record,
    leave,
    server: () => server,
  }
}
const click = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }))

async function toggleReference() {
  const { record, flush, patch, server } = setup()
  await record()
  const pending = Promise.withResolvers<void>()
  const apply = patch.getMockImplementation()!
  patch.mockImplementationOnce(async input => {
    await pending.promise
    return apply(input)
  })
  click('自由查阅')
  const ref = screen.getByRole('region', { name: '参考文档' })
  expect(ref.querySelector('img')).toBeNull()
  ref.scrollTop = 120
  click('大纲提示')
  expect(screen.getByRole('region', { name: '参考文档' })).toHaveTextContent(
    '标题',
  )
  expect(screen.queryByText(/非标题/)).toBeNull()
  click('完全脱稿')
  click('自由查阅')
  pending.resolve()
  await waitFor(() => expect(server().mode).toBe('reference'))
  return {
    starts: vi.mocked(startCapture).mock.calls.length,
    stops: flush.mock.calls.length,
    scrollTop: screen.getByRole('region', { name: '参考文档' }).scrollTop,
  }
}
async function transcriptAfterEdit() {
  const { record, emit, confirm, server, order } = setup()
  await record()
  emit({ type: 'partial', text: '临时甲' })
  emit({ type: 'partial', text: '临时乙' })
  expect(screen.queryByText(/临时甲/)).toBeNull()
  expect(screen.getByText(/临时乙/)).toBeVisible()
  confirm()
  expect(screen.queryByText(/临时乙/)).toBeNull()
  expect(screen.queryByRole('button', { name: '修正转写' })).toBeNull()
  click('完整转写')
  expect(screen.getAllByText(first.text)).toHaveLength(1)
  click('暂停')
  fireEvent.click(await screen.findByRole('button', { name: '修正转写' }))
  expect(order).toEqual(['frame', 'stop'])
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: '还能发送' },
  })
  click('保存修改')
  await waitFor(() => expect(server().transcriptVersion).toBe(2))
  await screen.findByText('还能发送')
  return server().segments.map(s => s.text)
}
async function restoreDraft() {
  const { wrapper } = setup({ streamState: 'interrupted', segments: [first] })
  const { result } = renderHook(() => useRetelling('s'), { wrapper })
  await waitFor(() => expect(result.current.session?.id).toBe('s'))
  return {
    micCalls: vi.mocked(startCapture).mock.calls.length,
    phase: result.current.phase,
  }
}
it('查阅原文后再打开，计时和滚动位置保留', async () =>
  expect(await toggleReference()).toMatchObject({
    starts: 1,
    stops: 0,
    scrollTop: 120,
  }))
it('临时字幕替换，确认句追加一次，暂停才可纠错', async () =>
  expect(await transcriptAfterEdit()).toEqual(['还能发送']))
it('恢复不申请麦克风权限', async () =>
  expect(await restoreDraft()).toEqual({ micCalls: 0, phase: 'paused' }))

it('切换账号时释放音轨与连接，丢弃旧事件', async () => {
  const { record, controller, abort, emit } = setup()
  await record()
  act(() => controller.abort())
  expect(vi.mocked(startCapture).mock.calls[0][1].aborted).toBe(true)
  expect(abort).toHaveBeenCalled()
  emit({ type: 'partial', text: '旧账号' })
  expect(screen.queryByText(/旧账号/)).toBeNull()
})
it('拒绝授权后不自动重试', async () => {
  const { mount } = setup()
  vi.mocked(startCapture).mockRejectedValueOnce(new Error('拒绝授权'))
  mount()
  fireEvent.click(await screen.findByRole('button', { name: '开始录音' }))
  await screen.findByRole('alert')
  expect(startCapture).toHaveBeenCalledOnce()
})
it.each(['设备中断', '断线'])(
  '%s 后清空未确认字幕，重读草稿并等待主动恢复',
  async reason => {
    const { record, emit, interrupted, load } = setup()
    const finish = vi.fn()
    await record({
      active: () => true,
      bind: vi.fn(),
      permission: async () => 'granted',
      finish,
    })
    emit({ type: 'partial', text: '尚未确认' })
    if (reason === '设备中断') interrupted.resolve(new Error('中断'))
    else emit({ type: 'error', code: 'network' })
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2))
    await waitFor(() =>
      expect(finish).toHaveBeenCalledWith(
        expect.objectContaining({
          failureReason:
            reason === '设备中断' ? 'capture_interrupted' : 'network',
          errorRendered: true,
        }),
        'not_received',
      ),
    )
    expect(screen.queryByText(/尚未确认/)).toBeNull()
    expect(startCapture).toHaveBeenCalledOnce()
    expect(vi.mocked(startCapture).mock.calls[0][1].aborted).toBe(true)
  },
)
it('封段后下一段使用新动作且保留旧段', async () => {
  const { record, confirm } = setup()
  await record()
  confirm()
  click('结束本段')
  fireEvent.click(await screen.findByRole('button', { name: '录制下一段' }))
  await waitFor(() => expect(connectStream).toHaveBeenCalledTimes(2))
  const [, session, action] = vi.mocked(connectStream).mock.calls[1]
  expect(action).toBe('new')
  expect(session.revision).toBe(5)
  click('完整转写')
  expect(screen.getByText(first.text)).toBeVisible()
})
it('冲突不重试写入，允许重载', async () => {
  const { patch, mount, load } = setup()
  patch.mockResolvedValueOnce(new Response(null, { status: 409 }))
  mount()
  fireEvent.click(await screen.findByRole('button', { name: '自由查阅' }))
  fireEvent.click(await screen.findByRole('button', { name: '重新加载' }))
  await waitFor(() => expect(load).toHaveBeenCalledTimes(2))
  expect(patch).toHaveBeenCalledOnce()
})

it('纠错写入期间离开或评估只拿到保存后的版本', async () => {
  const { wrapper, patch } = setup({ streamState: 'pause', segments: [first] })
  const pending = Promise.withResolvers<void>()
  const apply = patch.getMockImplementation()!
  patch.mockImplementationOnce(async input => {
    await pending.promise
    return apply(input)
  })
  const { result } = renderHook(() => useRetelling('s'), { wrapper })
  await waitFor(() => expect(result.current.phase).toBe('paused'))
  await act(async () => {
    const saving = result.current.edit?.([
      { segmentId: first.id, text: '还能发送' },
    ])
    const saved = result.current.drain()
    pending.resolve()
    await saving
    expect((await saved).segments[0].text).toBe('还能发送')
  })
})
it('连接时离开主动取消，迟到 ready 不申请麦克风', async () => {
  const { mount, leave } = setup()
  const pending =
    Promise.withResolvers<Awaited<ReturnType<typeof connectStream>>>()
  vi.mocked(connectStream).mockReturnValueOnce(pending.promise)
  mount()
  fireEvent.click(await screen.findByRole('button', { name: '开始录音' }))
  click('保存并返回')
  const dialog = await screen.findByRole('dialog')
  expect(vi.mocked(connectStream).mock.calls[0][0].signal.aborted).toBe(true)
  const abort = vi.fn()
  await act(async () =>
    pending.resolve({ send: vi.fn(), abort, stop: vi.fn() }),
  )
  expect(abort).toHaveBeenCalledOnce()
  expect(startCapture).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: '保存并返回' }))
  expect(leave).toHaveBeenCalledOnce()
})
it('录音时模式写入冲突不覆盖远端，停录后可以重载', async () => {
  const { record, patch } = setup()
  await record()
  patch.mockResolvedValueOnce(new Response(null, { status: 409 }))
  click('自由查阅')
  await screen.findByRole('alert')
  click('大纲提示')
  expect(patch).toHaveBeenCalledOnce()
  click('暂停')
  expect(await screen.findByRole('button', { name: '重新加载' })).toBeEnabled()
})
it('麦克风授权超时主动关闭流', async () => {
  const { mount, abort } = setup()
  vi.mocked(startCapture).mockReturnValueOnce(new Promise(() => {}))
  mount()
  const start = await screen.findByRole('button', { name: '开始录音' })
  vi.useFakeTimers()
  try {
    await act(async () => fireEvent.click(start))
    await act(async () => vi.advanceTimersByTimeAsync(60_000))
    expect(abort).toHaveBeenCalled()
    expect(vi.mocked(startCapture).mock.calls[0][1].aborted).toBe(true)
  } finally {
    vi.useRealTimers()
  }
})

it('同帧确认后保留下一句字幕，立即暂停且尾帧清空临时结果时仍提示补讲', async () => {
  const { record, confirm, emit, server } = setup()
  await record()
  confirm()
  emit({ type: 'partial', text: '临时乙句' })
  expect(screen.getByText('临时乙句')).toBeVisible()
  click('暂停')
  emit({ type: 'partial', text: '' })
  await screen.findByRole('button', { name: '继续录音' })
  expect(screen.queryByText('临时乙句')).toBeNull()
  expect(server().segments).toEqual([first])
  expect(screen.getByRole('alert')).toBeVisible()
})

it('纠错仅提交改动，保留其他段落的空白', async () => {
  const { mount, patch, server } = setup({
    streamState: 'pause',
    segments: [
      { ...first, text: ' 前段 ' },
      { ...first, id: 'p2' },
    ],
  })
  mount()
  fireEvent.click(await screen.findByRole('button', { name: '修正转写' }))
  fireEvent.change(screen.getAllByRole('textbox')[1]!, {
    target: { value: ' 后段 ' },
  })
  click('保存修改')
  await waitFor(() => expect(server().segments[1]?.text).toBe('后段'))
  expect(server().segments[0]?.text).toBe(' 前段 ')
  expect(patch.mock.calls[0]![0].edits).toEqual([
    { segmentId: 'p2', text: '后段' },
  ])
})

it('空的新段暂停并恢复后，临时字幕不与上一段拼接', async () => {
  const { mount, emit } = setup({
    streamState: 'pause',
    segments: [first],
    emptyCurrentSegment: true,
  })
  mount()
  fireEvent.click(await screen.findByRole('button', { name: '继续录音' }))
  await screen.findByRole('button', { name: '暂停' })
  emit({ type: 'partial', text: '新段' })
  expect(screen.getByText('新段')).toBeVisible()
  expect(screen.queryByText(first.text)).toBeNull()
  click('完整转写')
  expect(screen.getByText(first.text)).toBeVisible()
})

it('开始后一直没有输入时提示用户，恢复有效声音后自动收起且录音不中断', async () => {
  const { record, abort } = setup()
  await record()
  const send = vi.mocked(startCapture).mock.calls[0]![0]
  act(() => send(new ArrayBuffer(16000 * 2 * 5)))
  expect(screen.getByRole('alert')).toBeVisible()
  act(() => send(new Int16Array([1]).buffer))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(abort).not.toHaveBeenCalled()
})

it('全零后暂停仍能看到输入提示，重新录音会重新检测', async () => {
  const { record } = setup()
  await record()
  const send = vi.mocked(startCapture).mock.calls[0]![0]
  act(() => {
    for (let n = 0; n < 50; n++) send(new ArrayBuffer(3200))
  })
  click('暂停')
  await screen.findByRole('button', { name: '继续录音' })
  expect(screen.getByRole('alert')).toBeVisible()
  click('继续录音')
  await screen.findByRole('button', { name: '暂停' })
  expect(screen.queryByRole('alert')).toBeNull()
})

it('首拒时直接记录授权结果及实际挂载的提示，异步权限查询不会覆盖', async () => {
  const { mount } = setup()
  const finish = vi.fn()
  vi.mocked(startCapture).mockRejectedValueOnce(
    new MicrophoneError('拒绝', 'permission_denied'),
  )
  mount({
    active: () => true,
    bind: vi.fn(),
    permission: async () => 'not-determined',
    finish,
  })
  fireEvent.click(await screen.findByRole('button', { name: '开始录音' }))
  await screen.findByRole('alert')
  await waitFor(() =>
    expect(finish).toHaveBeenCalledWith(
      expect.objectContaining({
        permissionAfter: 'denied',
        captureResult: 'failed',
        failureReason: 'permission_denied',
        errorRendered: true,
        sentFrames: 0,
      }),
      'not_received',
    ),
  )
  expect(finish).toHaveBeenCalledOnce()
})
