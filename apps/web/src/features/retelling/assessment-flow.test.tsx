import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type {
  FinishInput,
  SessionDetail,
} from '@feynman-learn-partner/contracts'
import { testScope } from '@/test/scope'
import { withWorkspaceScope } from '@/test/workspace-scope'
import { useState } from 'react'
import { AssessmentProvider } from './assessment-provider'
import { OverviewPage } from './overview-page'
import { RoomPage } from './room-page'
import { useRetelling } from './use-retelling'
import { connectStream } from './stream'
import { startCapture } from './audio/capture'

vi.mock('./stream')
vi.mock('./audio/capture')
afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

function report(round: number, transcriptVersion = round) {
  return {
    id: 'r' + round,
    round,
    transcriptVersion,
    sessionId: 's',
    documentId: 'd',
    contentVersion: 'v',
    createdAt: '2026-12-20T08:00:00Z',
    summary: '反馈' + round,
    changes: '变化' + round,
    followUpQuestions: ['追问' + round],
    transcript: ['原讲解' + round],
    mastered: 1,
    total: 1,
    knowledgePoints: [
      {
        id: 'p',
        name: '握手',
        status: 'mastered' as const,
        reason: '确认成功',
      },
    ],
  }
}
const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const dialogButton = (name: string) =>
  waitFor(() =>
    within(screen.getByRole('dialog')).getByRole('button', { name }),
  )

async function setup(initial: Partial<SessionDetail> = {}) {
  const session: SessionDetail = {
    id: 's',
    documentId: 'd',
    contentVersion: 'v',
    title: 'TCP',
    mode: 'closed',
    markdown: '正文',
    streamState: 'pause',
    revision: 3,
    transcriptVersion: 2,
    reports: [report(1), report(2)],
    segments: [{ id: 'p1', text: '原讲解2', durationMs: 2300 }],
    status: 'draft',
    finalReportId: null,
    memoryStatus: null,
    finishedAt: null,
    ...initial,
  }
  const controller = new AbortController()
  const wrapper = withWorkspaceScope({
    ...testScope,
    signal: controller.signal,
  })
  const finish = vi.fn(async (input: FinishInput) => {
    session.status = 'finished'
    session.finalReportId = input.reportId
    session.finishedAt = '2026-12-20T08:00:00Z'
    session.memoryStatus =
      session.memoryStatus === 'pending' ? 'synced' : 'pending'
    return Response.json({
      status: session.status,
      memoryStatus: session.memoryStatus,
    })
  })
  let assessmentSignal: AbortSignal | null | undefined
  const assess = vi.fn(async (version: number) => {
    const next = report(session.reports.length + 1, version)
    session.reports.push(next)
    return Response.json(next)
  })
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname
    if (path === '/retellings/s/reports') {
      assessmentSignal = init.signal
      return assess(JSON.parse(String(init.body)).transcriptVersion)
    }
    if (path === '/retellings/s/finish')
      return finish(JSON.parse(String(init.body)))
    if (path === '/retellings/s') {
      if (init.method === 'PATCH') {
        session.transcriptVersion++
        session.revision++
        session.segments[0]!.text = JSON.parse(String(init.body)).edits[0].text
      }
      return Response.json(session)
    }
    const latest = {
      ...session,
      ...session.reports.at(-1),
      id: 's',
      statusCounts: {
        mastered: 1,
        partial: 0,
        misunderstood: 0,
        unverified: 0,
      },
    }
    if (path === '/retellings/history') return Response.json([latest])
    if (path === '/retellings/overview')
      return Response.json({
        documents: [
          {
            documentId: 'd',
            title: 'TCP',
            latest,
            completedCount: 1,
            draftId: null,
          },
        ],
        completedDocumentCount: 1,
        days: [{ date: '2026-12-20', count: 1, sessions: [latest] }],
      })
    return Response.json({})
  })
  const stop = vi.fn(async () => session)
  vi.mocked(connectStream).mockResolvedValue({
    send: vi.fn(),
    abort: vi.fn(),
    stop,
  })
  vi.mocked(startCapture).mockResolvedValue({
    stop: vi.fn(),
    interrupted: new Promise(() => {}),
  })
  const leave = vi.fn()
  function TestRoom({ exit }: { exit: () => void }) {
    return (
      <RoomPage
        room={useRetelling('s')}
        onBack={() => {
          leave()
          exit()
        }}
      />
    )
  }
  function Workspace() {
    const [inRoom, setInRoom] = useState(true)
    return (
      <AssessmentProvider onOpen={id => setInRoom(id === session.id)}>
        {inRoom ? (
          <TestRoom exit={() => setInRoom(false)} />
        ) : (
          <button onClick={() => setInRoom(true)}>打开草稿</button>
        )}
      </AssessmentProvider>
    )
  }
  const room = render(<Workspace />, { wrapper })
  await screen.findByRole('heading', { name: 'TCP', level: 1 })
  return {
    session,
    controller,
    signal: () => assessmentSignal,
    assess,
    finish,
    stop,
    leave,
    overview() {
      room.unmount()
      render(<OverviewPage onOpen={vi.fn()} />, { wrapper })
    },
  }
}

async function sentVersions() {
  const { session, assess, stop } = await setup({ reports: [report(1)] })
  const tail = Promise.withResolvers<SessionDetail>()
  stop.mockReturnValueOnce(tail.promise)
  click('继续录音')
  await screen.findByRole('button', { name: '暂停' })
  click('提交评估')
  await waitFor(() => expect(stop).toHaveBeenCalledTimes(1))
  expect(assess).not.toHaveBeenCalled()
  session.transcriptVersion = 3
  session.segments[0]!.text += '尾句'
  tail.resolve(session)
  await screen.findByText('反馈2')
  return assess.mock.calls.map(([version]) => version)
}

async function staleFinishCalls() {
  const { finish } = await setup()
  const end = button('结束复述')
  click('修正转写')
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: '纠错内容' },
  })
  expect(end).toBeDisabled()
  click('保存修改')
  await screen.findByText('纠错内容')
  click('结束复述')
  await dialogButton('评估并查看报告')
  expect(screen.queryByRole('button', { name: '结束并更新记忆' })).toBeNull()
  return finish.mock.calls.length
}

async function retryIds() {
  const { finish, overview, leave } = await setup()
  click('结束复述')
  await dialogButton('结束并更新记忆')
  expect(screen.getByText('反馈2')).toBeVisible()
  click('Close')
  expect(leave).not.toHaveBeenCalled()
  click('结束复述')
  const confirm = await dialogButton('结束并更新记忆')
  expect(finish).not.toHaveBeenCalled()
  fireEvent.click(confirm)
  fireEvent.click(await dialogButton('返回概览'))
  expect(leave).toHaveBeenCalledOnce()
  overview()
  await screen.findByText('追问2')
  expect(screen.getByLabelText('近 7 天复述')).toHaveTextContent('1 次')
  click('查看报告')
  const select = await screen.findByLabelText('查看历轮报告')
  fireEvent.change(select, { target: { value: 'r1' } })
  expect(screen.getByText('反馈1')).toBeVisible()
  expect(screen.queryByRole('button', { name: '重试同步' })).toBeNull()
  fireEvent.change(select, { target: { value: 'r2' } })
  click('重试同步')
  await waitFor(() => expect(finish).toHaveBeenCalledTimes(2))
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: '重试同步' })).toBeNull(),
  )
  expect(finish.mock.calls.map(([input]) => input.transcriptVersion)).toEqual([
    2, 2,
  ])
  fireEvent.change(select, { target: { value: 'r1' } })
  fireEvent.change(select, { target: { value: 'r2' } })
  expect(screen.queryByRole('button', { name: '重试同步' })).toBeNull()
  return finish.mock.calls.map(([input]) => input.reportId)
}

it('提交等到最后一句确认', async () =>
  expect(await sentVersions()).toEqual([3]))
it('修正后旧报告不能结束', async () => expect(await staleFinishCalls()).toBe(0))
it('确认结束前不写记忆，pending 只重试原报告', async () =>
  expect(await retryIds()).toEqual(['r2', 'r2']))

it('同版复用，切轮保留快照，主动继续时带上轮追问并新增片段', async () => {
  const { assess } = await setup()
  click('查看评估')
  const select = await screen.findByLabelText('查看历轮报告')
  fireEvent.change(select, { target: { value: 'r1' } })
  fireEvent.click(screen.getByText('查看本轮转写'))
  expect(within(screen.getByRole('dialog')).getByText('原讲解1')).toBeVisible()
  expect(
    within(screen.getByRole('dialog')).queryByRole('button', {
      name: '结束复述',
    }),
  ).toBeNull()
  fireEvent.change(select, { target: { value: 'r2' } })
  expect(assess).not.toHaveBeenCalled()
  expect(startCapture).not.toHaveBeenCalled()
  click('继续复述')
  await screen.findByRole('button', { name: '暂停' })
  expect(vi.mocked(connectStream).mock.calls[0]![2]).toBe('new')
  expect(screen.getByText('追问2')).toBeVisible()
})
it('空转写禁用，封存失败不提交', async () => {
  const { stop, assess } = await setup({
    reports: [],
    segments: [],
    transcriptVersion: 0,
  })
  expect(button('提交评估')).toBeDisabled()
  click('继续录音')
  await screen.findByRole('button', { name: '暂停' })
  act(() =>
    vi
      .mocked(connectStream)
      .mock.calls[0]![3]({ type: 'partial', text: '尾句' }),
  )
  stop.mockRejectedValueOnce(new Error())
  click('提交评估')
  await waitFor(() => expect(stop).toHaveBeenCalledOnce())
  await screen.findAllByRole('alert')
  expect(assess).not.toHaveBeenCalled()
})
it('失败后可重试，关闭后迟到的评估不覆盖纠错', async () => {
  const { assess } = await setup({ reports: [report(1)] })
  assess.mockResolvedValueOnce(new Response(null, { status: 502 }))
  click('提交评估')
  const retry = await dialogButton('重新评估')
  const pending = Promise.withResolvers<Response>()
  assess.mockReturnValueOnce(pending.promise)
  fireEvent.click(retry)
  await waitFor(() => expect(assess).toHaveBeenCalledTimes(2))
  click('Close')
  click('修正转写')
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '新内容' } })
  click('保存修改')
  await screen.findByText('新内容')
  await act(async () => pending.resolve(Response.json(report(2))))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText('新内容')).toBeVisible()
})
it('工作区释放后取消请求，忽略迟到的评估', async () => {
  const { controller, assess } = await setup({ reports: [] })
  const pending = Promise.withResolvers<Response>()
  assess.mockReturnValueOnce(pending.promise)
  const submit = button('提交评估')
  fireEvent.click(submit)
  fireEvent.click(submit)
  await waitFor(() => expect(assess).toHaveBeenCalledTimes(1))
  controller.abort()
  await act(async () => pending.resolve(Response.json(report(1))))
  expect(screen.queryByText('反馈1')).toBeNull()
})
it('结束请求失败时保留确认，重试期间禁止重复写入', async () => {
  const { finish, leave } = await setup()
  finish.mockResolvedValueOnce(new Response(null, { status: 503 }))
  click('结束复述')
  fireEvent.click(await dialogButton('结束并更新记忆'))
  await screen.findByRole('alert')
  expect(leave).not.toHaveBeenCalled()
  const pending = Promise.withResolvers<Response>()
  finish.mockReturnValueOnce(pending.promise)
  const submit = button('结束并更新记忆')
  fireEvent.click(submit)
  fireEvent.click(submit)
  expect(finish).toHaveBeenCalledTimes(2)
  pending.resolve(Response.json({ status: 'finished', memoryStatus: 'synced' }))
  fireEvent.click(await dialogButton('返回概览'))
  expect(leave).toHaveBeenCalledOnce()
})

it.each([
  [413, undefined, /上下文/],
  [409, 'model_not_configured', /默认模型/],
  [409, 'assessment_busy', /正在评估/],
  [409, 'empty_transcript', /补讲/],
] as const)(
  '评估失败 %i %s 时提供针对性处理，不直接重试',
  async (status, code, message) => {
    const { assess } = await setup({ reports: [] })
    assess.mockResolvedValueOnce(
      Response.json({ error: 'private-response', code }, { status }),
    )
    click('提交评估')
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(message)
    expect(alert).not.toHaveTextContent('private-response')
    expect(screen.queryByRole('button', { name: '重新评估' })).toBeNull()
  },
)

it('版本冲突后从服务端重载转写，避免重复提交过期版本', async () => {
  const { assess, session } = await setup({ reports: [] })
  assess.mockResolvedValueOnce(new Response(null, { status: 409 }))
  click('提交评估')
  await screen.findByRole('alert')
  session.segments[0]!.text = '其他窗口的转写'
  fireEvent.click(button('重新加载'))
  await screen.findByText('其他窗口的转写')
  expect(assess).toHaveBeenCalledOnce()
})

it('评估时尾句未确认则引导补讲，不重试旧转写', async () => {
  const { assess } = await setup({ reports: [] })
  click('继续录音')
  await screen.findByRole('button', { name: '暂停' })
  act(() =>
    vi
      .mocked(connectStream)
      .mock.calls[0]![3]({ type: 'partial', text: '最后一句' }),
  )
  click('提交评估')
  const dialog = within(screen.getByRole('dialog'))
  expect(await dialog.findByRole('alert')).toHaveTextContent(/补讲/)
  expect(dialog.queryByRole('button', { name: '重新评估' })).toBeNull()
  expect(assess).not.toHaveBeenCalled()
})

it('后台复用原请求，离开后通知可打开指定轮次，不自动跳转或再次提交', async () => {
  const { assess, session, signal } = await setup({ reports: [report(1)] })
  const pending = Promise.withResolvers<Response>()
  assess.mockReturnValueOnce(pending.promise)
  click('提交评估')
  fireEvent.click(await dialogButton('转到后台'))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText('TCP')).toBeVisible()
  expect(button('后台评估中')).toBeDisabled()
  click('保存并返回')
  fireEvent.click(await dialogButton('保存并返回'))
  expect(button('打开草稿')).toBeEnabled()
  expect(signal()?.aborted).toBe(false)
  session.reports.push(report(2), report(3))
  session.transcriptVersion = 3
  await act(async () => pending.resolve(Response.json(report(2))))
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(await screen.findByRole('button', { name: /查看报告/ }))
  const dialog = within(await screen.findByRole('dialog'))
  expect(await dialog.findByText('反馈2')).toBeVisible()
  expect(dialog.getByRole('combobox')).toHaveValue('r2')
  expect(assess).toHaveBeenCalledOnce()
})

it('评估中重新进入不能重复提交或改写转写，失败后可返回重试', async () => {
  const { assess } = await setup({ reports: [] })
  const pending = Promise.withResolvers<Response>()
  assess.mockReturnValueOnce(pending.promise)
  click('提交评估')
  fireEvent.click(await dialogButton('转到后台'))
  click('保存并返回')
  fireEvent.click(await dialogButton('保存并返回'))
  click('打开草稿')
  await screen.findByRole('heading', { name: 'TCP', level: 1 })
  expect(button('继续录音')).toBeDisabled()
  expect(button('修正转写')).toBeDisabled()
  expect(button('后台评估中')).toBeDisabled()
  await act(async () =>
    pending.resolve(
      Response.json({ error: 'private-detail' }, { status: 502 }),
    ),
  )
  expect(await screen.findByRole('alert')).not.toHaveTextContent(
    'private-detail',
  )
  fireEvent.click(screen.getByRole('button', { name: /返回复述/ }))
  const retry = await screen.findByRole('button', { name: '提交评估' })
  await waitFor(() => expect(retry).toBeEnabled())
  fireEvent.click(retry)
  await screen.findByText('反馈1')
  expect(assess).toHaveBeenCalledTimes(2)
})

it('退出工作区中止后台请求，不投递迟到通知', async () => {
  const { assess, controller, signal } = await setup({ reports: [] })
  const pending = Promise.withResolvers<Response>()
  assess.mockReturnValueOnce(pending.promise)
  click('提交评估')
  fireEvent.click(await dialogButton('转到后台'))
  controller.abort()
  expect(signal()?.aborted).toBe(true)
  await act(async () => pending.resolve(Response.json(report(1))))
  expect(screen.queryByRole('button', { name: /查看报告/ })).toBeNull()
})

it('追问各自成项，完整保留上一轮的问题', async () => {
  const questions = ['第一个问题', '第二个问题', '第三个问题']
  await setup({ reports: [{ ...report(1), followUpQuestions: questions }] })
  const list = within(screen.getByLabelText('AI 搭档')).getByRole('list')
  expect(
    within(list)
      .getAllByRole('listitem')
      .map(item => item.textContent),
  ).toEqual(questions)
})

it('转到后台保留原文阅读位置，在当前房间点击通知才打开报告', async () => {
  const { assess, session, leave } = await setup({
    reports: [],
    mode: 'reference',
  })
  const reference = screen.getByLabelText('参考文档')
  const pending = Promise.withResolvers<Response>()
  assess.mockReturnValueOnce(pending.promise)
  click('提交评估')
  fireEvent.click(await dialogButton('转到后台'))
  expect(leave).not.toHaveBeenCalled()
  expect(screen.getByLabelText('参考文档')).toBe(reference)
  const next = report(1, session.transcriptVersion)
  session.reports.push(next)
  await act(async () => pending.resolve(Response.json(next)))
  expect(screen.getByLabelText('参考文档')).toBe(reference)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(button('查看评估')).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: /查看报告/ }))
  await screen.findByText('反馈1')
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByText('反馈1')).toBeVisible()
  expect(dialog.getByRole('button', { name: '继续复述' })).toBeEnabled()
  expect(assess).toHaveBeenCalledOnce()
})

it('直接从复述页查看本轮报告后清除对应通知', async () => {
  const { assess, session } = await setup({ reports: [] })
  const pending = Promise.withResolvers<Response>()
  assess.mockReturnValueOnce(pending.promise)
  click('提交评估')
  fireEvent.click(await dialogButton('转到后台'))
  const next = report(1, session.transcriptVersion)
  session.reports.push(next)
  await act(async () => pending.resolve(Response.json(next)))
  expect(button('关闭评估通知')).toBeEnabled()
  click('查看评估')
  await screen.findByText('反馈1')
  click('Close')
  expect(screen.queryByRole('button', { name: '关闭评估通知' })).toBeNull()
  expect(assess).toHaveBeenCalledOnce()
})
