import { PageReadyContext } from '@/components/workspace/page-ready'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import type { Overview, SessionSummary } from '@/lib/http/rpc-types'
import { testScope } from '@/test/scope'
import { withWorkspaceScope } from '@/test/workspace-scope'
import { OverviewPage } from './overview-page'

const latest: SessionSummary = {
  id: 's3',
  documentId: 'a',
  title: 'TCP',
  deleted: false,
  finishedAt: '2026-12-20T08:00:00Z',
  round: 3,
  transcriptVersion: 3,
  finalReportId: 'r3',
  memoryStatus: 'synced',
  summary: '第三轮反馈',
  mastered: 1,
  total: 4,
  followUpQuestions: ['为何等待？'],
  statusCounts: { mastered: 1, partial: 1, misunderstood: 1, unverified: 1 },
}
type Doc = Overview['documents'][number]
const fresh: Doc = {
  documentId: 'b',
  title: 'React',
  deleted: false,
  draftId: null,
  draftUpdatedAt: null,
  completedCount: 0,
  latest: null,
}
const completed: Doc = {
  ...fresh,
  documentId: 'a',
  title: 'TCP',
  latest,
  completedCount: 2,
}
const draft: Doc = {
  ...fresh,
  draftId: 's1',
  draftUpdatedAt: '2026-12-18T00:00:00Z',
}

afterEach(() => vi.unstubAllGlobals())
function setup(
  documents: Doc[],
  { speech, model } = { speech: true, model: true },
  scope = testScope,
  offline = false,
) {
  const onOpen = vi.fn()
  const creates: unknown[] = []
  const sessions = documents.flatMap(d => (d.latest ? [d.latest] : []))
  const cancelled: AbortSignal[] = []
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname
    const signal = init.signal
    if (signal)
      signal.addEventListener('abort', () => cancelled.push(signal), {
        once: true,
      })
    if (offline) {
      return new Response(null, { status: 503 })
    }
    if (path === '/retellings/overview')
      return Response.json({
        documents,
        completedDocumentCount: sessions.length,
        days: Array.from({ length: 7 }, (_, i) => ({
          date: '2026-12-' + (14 + i),
          count: i === 6 ? sessions.length : 0,
          sessions: i === 6 ? sessions : [],
        })),
      })
    if (path === '/retellings/history')
      return Response.json([
        latest,
        { ...latest, id: 's2', finalReportId: 'r1' },
      ])
    if (path === '/retellings/s3' || path === '/retellings/s2')
      return Response.json({
        finalReportId: path.endsWith('s2') ? 'r1' : 'r3',
        segments: [{ text: '最新修正' }],
        reports: [1, 2, 3].map(round => ({
          ...latest,
          round,
          id: 'r' + round,
          summary: path + ' 反馈' + round,
          changes: '本轮补充' + round,
          knowledgePoints: Object.keys(latest.statusCounts).map(status => ({
            id: status,
            status,
            name: '要点' + status,
            reason: '依据' + status,
          })),
          transcript: ['当时的讲解' + round],
        })),
      })
    if (path === '/settings/speech')
      return Response.json({
        active: speech ? 'bailian' : null,
        providers: [
          { provider: 'bailian', configured: speech, displayName: '百炼' },
        ],
      })
    if (path === '/settings')
      return Response.json({
        conversationDefaults: { modelEntryId: model ? 'model' : null },
      })
    if (path === '/retellings' && init.method === 'POST') {
      creates.push(JSON.parse(String(init.body)))
      return Response.json({ id: 'new' })
    }
    return new Response(null, { status: 404 })
  })
  vi.stubGlobal('fetch', fetcher)
  const ready = vi.fn()
  render(
    <PageReadyContext.Provider value={ready}>
      <OverviewPage onOpen={onOpen} />
    </PageReadyContext.Provider>,
    {
      wrapper: withWorkspaceScope(scope),
    },
  )
  return {
    ready,
    onOpen,
    creates,
    user: userEvent.setup(),
    fetcher,
    cancelled,
    reconnect: () => {
      offline = false
    },
  }
}

it('同文档三轮只算一次完成', async () => {
  const { user, fetcher } = setup([fresh, completed])
  await screen.findByText('为何等待？')
  expect(screen.getByLabelText('近 7 天复述')).toHaveTextContent('1 次')
  expect(screen.getByLabelText('已复述文档')).toHaveTextContent('1 / 2 篇')
  const [url, init] = fetcher.mock.calls[0]!
  expect(new URL(url).searchParams.get('timeZone')).toBe(
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  )
  expect(new Headers(init.headers).get('X-Expected-User-Id')).toBe(
    testScope.userId,
  )
  await user.click(screen.getByRole('button', { name: /完成 1 次/ }))
  await user.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: /TCP/ }),
  )
  expect(await screen.findByText('/retellings/s3 反馈3')).toBeVisible()
  expect(screen.getByText('依据misunderstood')).toBeVisible()
  await user.selectOptions(screen.getByLabelText('查看历轮报告'), 'r1')
  await user.click(screen.getByText('查看本轮转写'))
  expect(screen.getByText('当时的讲解1')).toBeVisible()
  expect(screen.queryByText('最新修正')).toBeNull()
  await user.selectOptions(screen.getByLabelText('切换复述记录'), 's2')
  expect(await screen.findByText('/retellings/s2 反馈1')).toBeVisible()
})

it('恢复草稿不重新创建', async () => {
  const { user, onOpen, creates } = setup([
    { ...completed, draftId: 'old', draftUpdatedAt: '2026-12-12T00:00:00Z' },
    { ...draft, deleted: true },
  ])
  await screen.findByText('未完成的复述')
  await user.click(screen.getAllByRole('button', { name: /继续复述/ })[0]!)
  expect({ id: onOpen.mock.calls[0]?.[0], creates: creates.length }).toEqual({
    id: 's1',
    creates: 0,
  })
})

it('首次复述无角色选择和导入按钮', async () => {
  const { user, onOpen, creates } = setup([fresh])
  await user.click(
    (await screen.findAllByRole('button', { name: /开始复述/ }))[0]!,
  )
  const dialog = within(screen.getByRole('dialog'))
  expect(screen.queryByText(/学生|导入 Markdown/)).toBeNull()
  expect(dialog.getByRole('button', { name: /完全脱稿/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await user.click(dialog.getByRole('button', { name: /自由查阅/ }))
  await user.click(dialog.getByRole('button', { name: '开始复述' }))
  await waitFor(() => expect(onOpen).toHaveBeenCalledWith('new'))
  expect(creates).toEqual([{ documentId: 'b', mode: 'reference' }])
})

it.each([
  { speech: false, model: false },
  { speech: false, model: true },
  { speech: true, model: false },
])('缺少配置时提供统一的 AI 服务入口并阻止创建 %o', async services => {
  const { user } = setup([fresh], services)
  await user.click(
    (await screen.findAllByRole('button', { name: /开始复述/ }))[0]!,
  )
  const dialog = within(screen.getByRole('dialog'))
  expect(await dialog.findByRole('link')).toHaveAttribute(
    'href',
    '#/settings/ai-services',
  )
  expect(dialog.getByRole('button', { name: '开始复述' })).toBeDisabled()
})

it('搜索和状态筛选仅作用于列表，原文已删除只能回看', async () => {
  const { user } = setup([{ ...completed, deleted: true }, draft])
  const filter = await screen.findByRole('combobox')
  await user.selectOptions(filter, 'done')
  const search = screen.getByRole('searchbox')
  await user.type(search, 'rea')
  expect(screen.queryByRole('button', { name: /查看报告/ })).toBeNull()
  await user.clear(search)
  await user.click(screen.getByRole('button', { name: '查看报告' }))
  await screen.findByText('依据partial')
  expect(
    within(screen.getByRole('dialog')).queryByRole('button', {
      name: /再次复述|开始复述/,
    }),
  ).toBeNull()
})

it('空库引导到知识库', async () => {
  const { ready } = setup([])
  expect(ready).not.toHaveBeenCalled()
  await waitFor(() => expect(ready).toHaveBeenCalledOnce())
  expect(await screen.findByRole('link', { name: /知识库/ })).toHaveAttribute(
    'href',
    '#/knowledge',
  )
  expect(screen.queryByRole('button', { name: /开始复述/ })).toBeNull()
})

it('工作区释放取消请求，忽略旧结果', async () => {
  const controller = new AbortController()
  const { fetcher } = setup([completed], undefined, {
    ...testScope,
    signal: controller.signal,
  })
  controller.abort()
  expect(fetcher.mock.calls[0]![1].signal?.aborted).toBe(true)
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(screen.queryByText('为何等待？')).toBeNull()
})

it('加载失败后可重试读取当前工作区', async () => {
  const { user, fetcher, cancelled, reconnect } = setup(
    [completed],
    undefined,
    testScope,
    true,
  )
  const retry = await screen.findByRole('button', { name: '重试' })
  const old = fetcher.mock.calls.map(([, init]) => init.signal)
  reconnect()
  await user.click(retry)
  expect(await screen.findByText('为何等待？')).toBeVisible()
  expect(fetcher).toHaveBeenCalledTimes(old.length + 1)
  for (const signal of old) expect(cancelled).toContain(signal)
  const [url, init] = fetcher.mock.calls.at(-1)!
  expect(init.method).toBe('GET')
  expect(new URL(url).searchParams.get('timeZone')).toBe(
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  )
  expect(new URL(url).searchParams.get('date')).toBe(
    new Date().toLocaleDateString('sv-SE'),
  )
})

it('有旧草稿时仍可按当前原文新建，已删除的文档只能恢复草稿', async () => {
  const { user, onOpen, creates } = setup([
    draft,
    { ...completed, deleted: true, draftId: 'removed' },
  ])
  await screen.findByText('未完成的复述')
  const freshStart = screen.getByRole('button', { name: /按当前原文新建/ })
  await user.click(freshStart)
  const dialog = within(screen.getByRole('dialog'))
  await waitFor(() =>
    expect(dialog.getByRole('button', { name: '开始复述' })).toBeEnabled(),
  )
  await user.click(dialog.getByRole('button', { name: '开始复述' }))
  await waitFor(() => expect(onOpen).toHaveBeenCalledWith('new'))
  expect(creates).toEqual([{ documentId: 'b', mode: 'closed' }])
})
