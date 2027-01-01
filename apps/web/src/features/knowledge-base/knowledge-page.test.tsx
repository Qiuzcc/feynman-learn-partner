import { PageReadyContext } from '@/components/workspace/page-ready'
import { withWorkspaceScope } from '@/test/workspace-scope'
import { testScope } from '@/test/scope'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { renderWithProbeRouter } from '@/test/router'
import { ConversationApiError } from '@/lib/http/request'
import type { KnowledgeDocumentSummary } from '@/lib/http/rpc-types'
import { KnowledgePage } from './knowledge-page'

const apiMocks = vi.hoisted(() => ({
  importMarkdown: vi.fn(),
  renameKnowledgeDocument: vi.fn(),
  listKnowledgeDocuments: vi.fn(),
  setKnowledgeDocumentFavorite: vi.fn(),
  deleteKnowledgeDocument: vi.fn(),
}))

const conversationState = { scope: testScope }

const calls = vi.hoisted(() => ({
  readAborted: vi.fn(),
  writes: [] as AbortSignal[],
}))
vi.mock('@/features/knowledge-base/api', () => ({
  knowledgeApi: ({ signal }: { signal: AbortSignal }) => ({
    ...apiMocks,
    listKnowledgeDocuments(...args: unknown[]) {
      signal.addEventListener('abort', calls.readAborted, { once: true })
      return apiMocks.listKnowledgeDocuments(...args)
    },
    setKnowledgeDocumentFavorite(...args: unknown[]) {
      calls.writes.push(signal)
      return apiMocks.setKnowledgeDocumentFavorite(...args)
    },
  }),
}))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

const document: KnowledgeDocumentSummary = {
  id: 'doc-1',
  title: '项目说明',
  favorite: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  lastAccessedAt: '2026-01-02T00:00:00.000Z',
}

async function renderRoute(
  collapsed = false,
  onToggleSidebar = vi.fn(),
  ready: (() => void) | null = null,
) {
  await renderWithProbeRouter(
    <TestWorkspace>
      <PageReadyContext.Provider value={ready}>
        <KnowledgePage
          sidebarCollapsed={collapsed}
          onToggleSidebar={onToggleSidebar}
        />
      </PageReadyContext.Provider>
    </TestWorkspace>,
  )
  return onToggleSidebar
}

beforeEach(() => {
  vi.useRealTimers()
  calls.readAborted.mockClear()
  calls.writes.length = 0
  conversationState.scope = {
    ...testScope,
    signal: new AbortController().signal,
  }
  for (const mock of Object.values(apiMocks)) mock.mockReset()
  apiMocks.listKnowledgeDocuments.mockResolvedValue([document])
  apiMocks.setKnowledgeDocumentFavorite.mockResolvedValue({
    ...document,
    favorite: true,
  })
  apiMocks.deleteKnowledgeDocument.mockResolvedValue(undefined)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('KnowledgeRoute', () => {
  it('列表行内重命名只提交一次，刷新当前收藏筛选', async () => {
    const user = userEvent.setup()
    const updated = { ...document, title: '新版说明', favorite: true }
    apiMocks.listKnowledgeDocuments.mockResolvedValue([
      { ...document, favorite: true },
    ])
    const request = deferred<KnowledgeDocumentSummary>()
    apiMocks.renameKnowledgeDocument.mockReturnValueOnce(request.promise)
    await renderRoute()
    await user.click(screen.getByRole('tab', { name: '收藏' }))
    await user.click(
      await screen.findByRole('button', { name: '重命名 项目说明' }),
    )
    const input = screen.getByRole('textbox', { name: '文档名称' })
    expect(input).toHaveFocus()
    expect(input).toHaveValue(document.title)
    await user.clear(input)
    await user.type(input, '  新版说明  {Enter}')
    expect(apiMocks.renameKnowledgeDocument).toHaveBeenCalledExactlyOnceWith(
      document.id,
      updated.title,
    )
    expect(screen.getByRole('button', { name: '删除 项目说明' })).toBeDisabled()
    apiMocks.listKnowledgeDocuments.mockResolvedValue([updated])
    const reads = apiMocks.listKnowledgeDocuments.mock.calls.length
    await act(async () => request.resolve(updated))
    expect(
      await screen.findByRole('button', { name: '打开 新版说明' }),
    ).toBeEnabled()
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledTimes(reads + 1)
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenLastCalledWith({
      tab: 'favorites',
      query: '',
      sort: 'recent',
    })
  })

  it('列表重命名取消、空名称和未变更不写入，失败后可以重试', async () => {
    const user = userEvent.setup()
    apiMocks.renameKnowledgeDocument.mockRejectedValueOnce(new Error('failed'))
    await renderRoute()
    const rename = await screen.findByRole('button', {
      name: '重命名 项目说明',
    })
    for (const value of ['取消{Escape}', '  {Enter}', '项目说明{Enter}']) {
      await user.click(rename)
      const input = screen.getByRole('textbox', { name: '文档名称' })
      await user.clear(input)
      await user.type(input, value)
      expect(
        screen.getByRole('button', { name: '打开 项目说明' }),
      ).toBeEnabled()
    }
    expect(apiMocks.renameKnowledgeDocument).not.toHaveBeenCalled()
    await user.click(rename)
    const input = screen.getByRole('textbox', { name: '文档名称' })
    fireEvent.change(input, { target: { value: '新名称' } })
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect(apiMocks.renameKnowledgeDocument).not.toHaveBeenCalled()
    await user.tab()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByLabelText('文档名称')).toHaveValue('新名称')
    await user.click(input)
    await user.tab()
    expect(apiMocks.renameKnowledgeDocument).toHaveBeenCalledOnce()
    const updated = { ...document, title: '新名称' }
    apiMocks.renameKnowledgeDocument.mockResolvedValue(updated)
    apiMocks.listKnowledgeDocuments.mockResolvedValue([updated])
    await user.click(input)
    await user.keyboard('{Enter}')
    await screen.findByRole('button', { name: '打开 新名称' })
    expect(apiMocks.renameKnowledgeDocument).toHaveBeenCalledTimes(2)
  })

  describe('批量导入', () => {
    const first = new File(['甲'], '笔记.md')
    const second = new File(['乙'], '补充.markdown')
    const empty = new File([' '], '空.md')

    async function fromRetelling() {
      const onReturn = vi.fn()
      const view = await renderWithProbeRouter(
        <TestWorkspace>
          <KnowledgePage
            fromRetelling
            onReturn={onReturn}
            sidebarCollapsed={false}
            onToggleSidebar={vi.fn()}
          />
        </TestWorkspace>,
      )
      await screen.findByText('项目说明')
      return {
        onReturn,
        input: screen.getByLabelText('选择 Markdown 文件'),
        unmount: view.unmount,
      }
    }

    it('按选择顺序串行提交同名文件，更新进度并在整批完成后只刷新一次', async () => {
      const one = deferred<KnowledgeDocumentSummary>()
      const two = deferred<KnowledgeDocumentSummary>()
      apiMocks.importMarkdown
        .mockReturnValueOnce(one.promise)
        .mockReturnValueOnce(two.promise)
      await renderRoute()
      await screen.findByText('项目说明')
      const input = screen.getByLabelText('选择 Markdown 文件')
      const button = screen.getByRole('button', { name: /导入 Markdown/ })
      await userEvent.upload(input, [first, new File(['乙'], first.name)])
      await waitFor(() =>
        expect(apiMocks.importMarkdown).toHaveBeenCalledOnce(),
      )
      expect(button).toHaveTextContent('1/2')
      expect(input).toBeDisabled()
      expect(apiMocks.importMarkdown).toHaveBeenCalledWith({
        fileName: first.name,
        content: '甲',
      })
      await act(async () => one.resolve(document))
      await waitFor(() =>
        expect(apiMocks.importMarkdown).toHaveBeenCalledTimes(2),
      )
      expect(apiMocks.importMarkdown).toHaveBeenLastCalledWith({
        fileName: first.name,
        content: '乙',
      })
      expect(button).toHaveTextContent('2/2')
      expect(button).toBeDisabled()
      expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledOnce()
      await act(async () => two.resolve(document))
      await waitFor(() =>
        expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledTimes(2),
      )
      expect(screen.getByRole('status')).toHaveTextContent('2')
      expect(input).toBeEnabled()
    })

    it('校验或提交失败后继续导入，展示失败文件并保留复述返回入口', async () => {
      const { input, onReturn } = await fromRetelling()
      apiMocks.importMarkdown.mockRejectedValueOnce(new Error('请求失败'))
      apiMocks.listKnowledgeDocuments.mockResolvedValueOnce([
        document,
        { ...document, id: 'doc-2', title: '乙' },
      ])
      await userEvent.upload(input, [empty, first, second])
      expect(await screen.findByText('乙')).toBeInTheDocument()
      expect(apiMocks.importMarkdown).toHaveBeenCalledTimes(2)
      expect(apiMocks.importMarkdown).toHaveBeenLastCalledWith({
        fileName: second.name,
        content: '乙',
      })
      const alert = screen.getByRole('alert')
      expect(alert).toHaveTextContent(empty.name)
      expect(alert).toHaveTextContent(first.name)
      expect(alert).not.toHaveTextContent(second.name)
      expect(onReturn).not.toHaveBeenCalled()
      await userEvent.click(
        within(alert).getByRole('button', { name: /返回复述/ }),
      )
      expect(onReturn).toHaveBeenCalledOnce()
    })

    it('全部失败保留原列表，重选成功后清除失败详情', async () => {
      await renderRoute()
      await screen.findByText('项目说明')
      const input = screen.getByLabelText('选择 Markdown 文件')
      await userEvent.upload(input, [
        empty,
        new File([new Uint8Array([255])], '编码.md'),
      ])
      const alert = await screen.findByRole('alert')
      expect(within(alert).getAllByRole('listitem')).toHaveLength(2)
      expect(apiMocks.importMarkdown).not.toHaveBeenCalled()
      expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledOnce()
      expect(screen.getByText('项目说明')).toBeInTheDocument()
      await userEvent.upload(input, [first, second])
      await waitFor(() =>
        expect(apiMocks.importMarkdown).toHaveBeenCalledTimes(2),
      )
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('游客库满后不再读取剩余文件，区分提交失败和跳过的数量', async () => {
      conversationState.scope = { ...testScope, kind: 'anonymous' }
      await renderRoute()
      await screen.findByText('项目说明')
      const next = new File(['丙'], '剩余.md')
      const read = vi.spyOn(next, 'arrayBuffer')
      apiMocks.importMarkdown
        .mockResolvedValueOnce(document)
        .mockRejectedValueOnce(
          new ConversationApiError(
            'full',
            409,
            undefined,
            'guest_library_full',
          ),
        )
      await userEvent.upload(screen.getByLabelText('选择 Markdown 文件'), [
        first,
        second,
        next,
        empty,
      ])
      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent(second.name)
      expect(alert).toHaveTextContent('2')
      expect(within(alert).getAllByRole('listitem')).toHaveLength(1)
      expect(read).not.toHaveBeenCalled()
      expect(apiMocks.importMarkdown).toHaveBeenCalledTimes(2)
      await waitFor(() =>
        expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledTimes(2),
      )
    })

    it('全部成功才自动返回复述一次', async () => {
      const { input, onReturn } = await fromRetelling()
      const last = deferred<KnowledgeDocumentSummary>()
      apiMocks.importMarkdown
        .mockResolvedValueOnce(document)
        .mockReturnValueOnce(last.promise)
      await userEvent.upload(input, [first, second])
      await waitFor(() =>
        expect(apiMocks.importMarkdown).toHaveBeenCalledTimes(2),
      )
      expect(onReturn).not.toHaveBeenCalled()
      await act(async () => last.resolve(document))
      expect(onReturn).toHaveBeenCalledOnce()
    })

    it.each(['释放工作区', '离开页面'])(
      '%s停止后续提交和跳转',
      async action => {
        const controller = new AbortController()
        conversationState.scope = { ...testScope, signal: controller.signal }
        const { input, onReturn, unmount } = await fromRetelling()
        const pending = deferred<KnowledgeDocumentSummary>()
        apiMocks.importMarkdown.mockReturnValueOnce(pending.promise)
        fireEvent.change(input, { target: { files: [first, second] } })
        await waitFor(() =>
          expect(apiMocks.importMarkdown).toHaveBeenCalledOnce(),
        )
        if (action === '释放工作区') controller.abort()
        else unmount()
        await act(async () => pending.resolve(document))
        expect(apiMocks.importMarkdown).toHaveBeenCalledOnce()
        expect(onReturn).not.toHaveBeenCalled()
      },
    )
  })

  async function requestsForInvalidFiles() {
    await renderRoute()
    await screen.findByText('项目说明')
    const input = screen.getByLabelText('选择 Markdown 文件')
    for (const file of [
      new File(['PDF'], '笔记.pdf'),
      new File([' \n'], '空.md'),
    ]) {
      fireEvent.change(input, { target: { files: [file] } })
      await waitFor(() => expect(input).toBeEnabled())
      expect(screen.getByRole('alert')).toBeInTheDocument()
      expect(screen.getByText('项目说明')).toBeInTheDocument()
    }
    return apiMocks.importMarkdown.mock.calls
  }

  it('拒绝 PDF 和空正文', async () =>
    expect(await requestsForInvalidFiles()).toHaveLength(0))

  it('单次导入完成前禁止重复提交，成功刷新文档', async () => {
    const pending = deferred<KnowledgeDocumentSummary>()
    apiMocks.importMarkdown.mockReturnValueOnce(pending.promise)
    await renderRoute()
    await screen.findByText('项目说明')
    const button = screen.getByRole('button', { name: /导入 Markdown/ })
    const input = screen.getByLabelText('选择 Markdown 文件')
    const pick = vi.spyOn(input, 'click')
    fireEvent.click(button)
    expect(pick).toHaveBeenCalledOnce()
    const file = new File(['# 网络'], '笔记.md')
    fireEvent.change(input, { target: { files: [file] } })
    expect(button).toBeDisabled()
    fireEvent.change(input, { target: { files: [file] } })
    await waitFor(() =>
      expect(apiMocks.importMarkdown).toHaveBeenCalledWith({
        fileName: '笔记.md',
        content: '# 网络',
      }),
    )
    expect(apiMocks.importMarkdown).toHaveBeenCalledOnce()
    const imported = { ...document, id: 'doc-2', title: '网络' }
    apiMocks.listKnowledgeDocuments.mockResolvedValueOnce([imported, document])
    await act(async () => pending.resolve(imported))
    expect(await screen.findByText('网络')).toBeInTheDocument()
    expect(button).toBeEnabled()
    expect(screen.getByLabelText('文档总数')).toHaveTextContent('2')
  })

  it('提交失败保留列表并允许重试', async () => {
    apiMocks.importMarkdown.mockRejectedValueOnce(new Error('请求失败'))
    await renderRoute()
    await screen.findByText('项目说明')
    const input = screen.getByLabelText('选择 Markdown 文件')
    await userEvent.upload(input, new File(['正文'], '笔记.md'))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByText('项目说明')).toBeInTheDocument()
    expect(input).toBeEnabled()
    expect(screen.getByLabelText('文档总数')).toHaveTextContent('1')
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledOnce()
  })

  it('读取文件时释放工作区不会提交到新身份', async () => {
    const controller = new AbortController()
    conversationState.scope = { ...testScope, signal: controller.signal }
    await renderRoute()
    await screen.findByText('项目说明')
    const input = screen.getByLabelText('选择 Markdown 文件')
    const file = new File(['正文'], '笔记.md')
    const bytes = deferred<ArrayBuffer>()
    vi.spyOn(file, 'arrayBuffer').mockReturnValueOnce(bytes.promise)
    fireEvent.change(input, { target: { files: [file] } })
    controller.abort()
    await act(async () =>
      bytes.resolve(new TextEncoder().encode('正文').buffer),
    )
    expect(apiMocks.importMarkdown).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('首次加载期间不猜测总数，空库返回后显示零', async () => {
    const pending = deferred<KnowledgeDocumentSummary[]>()
    apiMocks.listKnowledgeDocuments.mockReturnValueOnce(pending.promise)
    const ready = vi.fn()
    await renderRoute(false, vi.fn(), ready)
    expect(ready).not.toHaveBeenCalled()
    expect(screen.queryByLabelText('文档总数')).not.toBeInTheDocument()
    await act(async () => pending.resolve([]))
    await waitFor(() => expect(ready).toHaveBeenCalledOnce())
    expect(screen.getByLabelText('文档总数')).toHaveTextContent('0')
    expect(
      screen.getAllByRole('button', { name: /导入 Markdown/ }),
    ).toHaveLength(1)
  })

  it('切到空收藏仍显示全库篇数且不补发请求', async () => {
    const user = userEvent.setup()
    apiMocks.listKnowledgeDocuments
      .mockResolvedValueOnce([document])
      .mockResolvedValueOnce([])
    await renderRoute()
    await screen.findByText('项目说明')
    await user.click(screen.getByRole('tab', { name: '收藏' }))
    await waitFor(() =>
      expect(screen.queryByText('项目说明')).not.toBeInTheDocument(),
    )
    expect(screen.getByLabelText('文档总数')).toHaveTextContent('1')
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledTimes(2)
  })

  it.each(['导入', '删除'])('收藏中%s后等待全库请求恢复总数', async action => {
    const user = userEvent.setup()
    const favorite = { ...document, favorite: true }
    apiMocks.listKnowledgeDocuments
      .mockResolvedValueOnce([favorite])
      .mockResolvedValueOnce([favorite])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(
        action === '删除'
          ? []
          : [favorite, { ...document, id: 'doc-2', title: '新文档' }],
      )
    await renderRoute()
    await screen.findByText('项目说明')
    await user.click(screen.getByRole('tab', { name: '收藏' }))
    expect(screen.getByLabelText('文档总数')).toHaveTextContent('1')
    if (action === '删除') {
      await user.click(screen.getByRole('button', { name: '删除 项目说明' }))
      await user.click(screen.getByRole('button', { name: '确认删除' }))
    } else {
      await user.upload(
        screen.getByLabelText('选择 Markdown 文件'),
        new File(['正文'], '笔记.md'),
      )
    }
    await waitFor(() =>
      expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledTimes(3),
    )
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenLastCalledWith({
      tab: 'favorites',
      query: '',
      sort: 'recent',
    })
    expect(screen.queryByLabelText('文档总数')).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { selected: false }))
    expect(await screen.findByLabelText('文档总数')).toHaveTextContent(
      action === '删除' ? '0' : '2',
    )
  })

  it('切换身份后直到新请求成功都不显示旧篇数', async () => {
    const old = deferred<KnowledgeDocumentSummary[]>()
    const next = deferred<KnowledgeDocumentSummary[]>()
    apiMocks.listKnowledgeDocuments
      .mockResolvedValueOnce([document])
      .mockReturnValueOnce(old.promise)
      .mockReturnValueOnce(next.promise)
    const page = () => (
      <TestWorkspace>
        <KnowledgePage sidebarCollapsed={false} onToggleSidebar={vi.fn()} />
      </TestWorkspace>
    )
    const view = await renderWithProbeRouter(page())
    await screen.findByText('项目说明')
    expect(screen.getByLabelText('文档总数')).toHaveTextContent('1')
    await userEvent.selectOptions(screen.getByRole('combobox'), 'created')
    conversationState.scope = { ...testScope, userId: 'other', epoch: 2 }
    view.rerenderUi(page())
    expect(screen.queryByLabelText('文档总数')).not.toBeInTheDocument()
    await act(async () => old.resolve([document]))
    expect(screen.queryByLabelText('文档总数')).not.toBeInTheDocument()
    await act(async () => next.resolve([]))
    expect(screen.getByLabelText('文档总数')).toHaveTextContent('0')
  })

  it('loads all documents for the current workspace', async () => {
    await renderRoute()

    expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledWith({
      tab: 'recent',
      query: '',
      sort: 'recent',
    })
  })

  it('expands the sidebar from a collapsed header', async () => {
    const user = userEvent.setup()
    const onToggleSidebar = await renderRoute(true)

    await user.click(screen.getByRole('button', { name: '展开会话栏' }))
    expect(onToggleSidebar).toHaveBeenCalledTimes(1)
  })

  it('requests favorites immediately and created sorting immediately', async () => {
    const user = userEvent.setup()
    await renderRoute()
    await screen.findByText('项目说明')
    apiMocks.listKnowledgeDocuments.mockClear()

    await user.click(screen.getByRole('tab', { name: '收藏' }))
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenLastCalledWith({
      tab: 'favorites',
      query: '',
      sort: 'recent',
    })
    await user.selectOptions(
      screen.getByRole('combobox', { name: '排序方式' }),
      'created',
    )
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenLastCalledWith({
      tab: 'favorites',
      query: '',
      sort: 'created',
    })
  })

  it('左右键切换分类并移动焦点', async () => {
    const user = userEvent.setup()
    await renderRoute()
    await screen.findByText('项目说明')
    const all = screen.getByRole('tab', { selected: true })
    all.focus()
    await user.keyboard('{ArrowRight}')
    expect(
      screen.getByRole('tab', { name: '收藏', selected: true }),
    ).toHaveFocus()
    await user.keyboard('{ArrowLeft}')
    expect(screen.getByRole('tab', { selected: true })).toBe(all)
    expect(all).toHaveFocus()
  })

  it('列表失败时不显示空态，切换分类后清除过期错误', async () => {
    const pending = deferred<KnowledgeDocumentSummary[]>()
    apiMocks.listKnowledgeDocuments
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('网络失败'))
      .mockReturnValueOnce(pending.promise)
    await renderRoute()
    await userEvent.click(screen.getByRole('tab', { name: '收藏' }))
    await screen.findByRole('alert')
    expect(
      screen.queryByRole('button', { name: '查看全部文档' }),
    ).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('tab', { selected: false }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await act(async () => pending.resolve([]))
  })

  it('debounces search by 250ms', async () => {
    vi.useFakeTimers()
    await renderRoute()
    await act(async () => {})
    apiMocks.listKnowledgeDocuments.mockClear()

    fireEvent.change(screen.getByRole('searchbox', { name: '搜索文档' }), {
      target: { value: '合同' },
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(249)
    })
    expect(apiMocks.listKnowledgeDocuments).not.toHaveBeenCalled()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledWith({
      tab: 'recent',
      query: '合同',
      sort: 'recent',
    })
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(screen.getByRole('status')).toHaveTextContent('1')
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: '合同2' },
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(249)
    })
    expect(screen.getByRole('status')).not.toHaveTextContent('1')
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledTimes(1)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('tab', { name: '收藏' }))
    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: 'created' },
    })
    await act(async () => {})
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenLastCalledWith({
      tab: 'favorites',
      sort: 'created',
      query: '合同2',
    })
  })

  it('updates a row after favoriting', async () => {
    const user = userEvent.setup()
    await renderRoute()
    await screen.findByText('项目说明')
    apiMocks.listKnowledgeDocuments.mockResolvedValue([
      { ...document, favorite: true },
    ])

    await user.click(screen.getByRole('button', { name: '收藏 项目说明' }))
    expect(
      await screen.findByRole('button', { name: '取消收藏 项目说明' }),
    ).toBeInTheDocument()
    expect(apiMocks.setKnowledgeDocumentFavorite).toHaveBeenCalledWith(
      'doc-1',
      true,
    )
  })

  it('confirms deletion, cancels without a request and removes the row on confirmation', async () => {
    const user = userEvent.setup()
    await renderRoute()
    await screen.findByText('项目说明')

    await user.click(screen.getByRole('button', { name: '删除 项目说明' }))
    expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription(
      /复述快照.*保留|保留.*复述快照/,
    )
    await user.click(screen.getByRole('button', { name: '取消' }))
    expect(apiMocks.deleteKnowledgeDocument).not.toHaveBeenCalled()
    expect(screen.getByText('项目说明')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '删除 项目说明' }))
    apiMocks.listKnowledgeDocuments.mockResolvedValue([])
    await user.click(screen.getByRole('button', { name: '确认删除' }))
    await waitFor(() =>
      expect(screen.queryByText('项目说明')).not.toBeInTheDocument(),
    )
    expect(apiMocks.deleteKnowledgeDocument).toHaveBeenCalledWith('doc-1')
  })

  it('reloads after favoriting so an older in-flight list cannot restore stale data', async () => {
    const user = userEvent.setup()
    const olderList = deferred<KnowledgeDocumentSummary[]>()
    const updated = { ...document, favorite: true }
    apiMocks.listKnowledgeDocuments
      .mockResolvedValueOnce([document])
      .mockReturnValueOnce(olderList.promise)
      .mockResolvedValueOnce([updated])
    await renderRoute()
    await screen.findByText('项目说明')
    await act(async () => {
      window.document.dispatchEvent(
        new Event('visibilitychange', { bubbles: true }),
      )
    })
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledTimes(2)

    await user.click(screen.getByRole('button', { name: '收藏 项目说明' }))
    expect(
      await screen.findByRole('button', { name: '取消收藏 项目说明' }),
    ).toBeInTheDocument()
    await act(async () => {
      olderList.resolve([document])
    })
    expect(
      screen.getByRole('button', { name: '取消收藏 项目说明' }),
    ).toBeInTheDocument()
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledTimes(3)
  })

  it('reloads after deleting so an older in-flight list cannot restore the deleted row', async () => {
    const user = userEvent.setup()
    const olderList = deferred<KnowledgeDocumentSummary[]>()
    apiMocks.listKnowledgeDocuments
      .mockResolvedValueOnce([document])
      .mockReturnValueOnce(olderList.promise)
      .mockResolvedValueOnce([])
    await renderRoute()
    await screen.findByText('项目说明')
    await act(async () => {
      window.document.dispatchEvent(
        new Event('visibilitychange', { bubbles: true }),
      )
    })
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledTimes(2)

    await user.click(screen.getByRole('button', { name: '删除 项目说明' }))
    await user.click(screen.getByRole('button', { name: '确认删除' }))
    await waitFor(() =>
      expect(screen.queryByText('项目说明')).not.toBeInTheDocument(),
    )
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledTimes(3)

    await act(async () => {
      olderList.resolve([document])
    })
    expect(screen.queryByText('项目说明')).not.toBeInTheDocument()
  })

  it('删除与旧列表同批完成，后续刷新失败时也不恢复已删除行或过期篇数', async () => {
    const user = userEvent.setup()
    const deletion = deferred<void>()
    const olderList = deferred<KnowledgeDocumentSummary[]>()
    apiMocks.deleteKnowledgeDocument.mockReturnValueOnce(deletion.promise)
    apiMocks.listKnowledgeDocuments
      .mockResolvedValueOnce([document])
      .mockReturnValueOnce(olderList.promise)
      .mockRejectedValueOnce(new Error('刷新失败'))
    await renderRoute()
    await screen.findByText('项目说明')
    await act(async () => {
      window.document.dispatchEvent(
        new Event('visibilitychange', { bubbles: true }),
      )
    })
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledTimes(2)
    await user.click(screen.getByRole('button', { name: '删除 项目说明' }))
    await user.click(screen.getByRole('button', { name: '确认删除' }))
    await act(async () => {
      deletion.resolve()
      olderList.resolve([document])
    })
    await screen.findByRole('alert')
    expect(screen.queryByLabelText('文档总数')).not.toBeInTheDocument()
    expect(screen.queryByText('项目说明')).not.toBeInTheDocument()
  })

  it('disables same-row actions until a delayed favorite response completes', async () => {
    const user = userEvent.setup()
    const favorite = deferred<KnowledgeDocumentSummary>()
    apiMocks.setKnowledgeDocumentFavorite.mockReturnValueOnce(favorite.promise)
    apiMocks.listKnowledgeDocuments
      .mockResolvedValueOnce([document])
      .mockResolvedValue([{ ...document, favorite: true }])
    await renderRoute()
    await screen.findByText('项目说明')

    await user.click(screen.getByRole('button', { name: '收藏 项目说明' }))
    expect(
      screen.getByRole('button', { name: '取消收藏 项目说明' }),
    ).toBeDisabled()
    expect(screen.getByRole('button', { name: '删除 项目说明' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: '删除 项目说明' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '取消收藏 项目说明' }))
    expect(apiMocks.setKnowledgeDocumentFavorite).toHaveBeenCalledTimes(1)

    await act(async () => {
      favorite.resolve({ ...document, favorite: true })
    })
    expect(
      await screen.findByRole('button', { name: '取消收藏 项目说明' }),
    ).toBeEnabled()
    expect(screen.getByRole('button', { name: '删除 项目说明' })).toBeEnabled()
  })

  it('disables same-row actions until a delayed delete response completes', async () => {
    const user = userEvent.setup()
    const deletion = deferred<void>()
    apiMocks.deleteKnowledgeDocument.mockReturnValueOnce(deletion.promise)
    apiMocks.listKnowledgeDocuments
      .mockResolvedValueOnce([document])
      .mockResolvedValue([])
    await renderRoute()
    await screen.findByText('项目说明')

    await user.click(screen.getByRole('button', { name: '删除 项目说明' }))
    await user.click(screen.getByRole('button', { name: '确认删除' }))
    expect(screen.getByRole('button', { name: '收藏 项目说明' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: '收藏 项目说明' }))
    expect(apiMocks.setKnowledgeDocumentFavorite).not.toHaveBeenCalled()

    await act(async () => {
      deletion.resolve()
    })
    await waitFor(() =>
      expect(screen.queryByText('项目说明')).not.toBeInTheDocument(),
    )
    expect(apiMocks.deleteKnowledgeDocument).toHaveBeenCalledTimes(1)
  })

  it('reconciles a completed favorite with the newly selected tab', async () => {
    const user = userEvent.setup()
    const favorite = deferred<KnowledgeDocumentSummary>()
    apiMocks.setKnowledgeDocumentFavorite.mockReturnValueOnce(favorite.promise)
    apiMocks.listKnowledgeDocuments
      .mockResolvedValueOnce([document])
      .mockReturnValueOnce(deferred<KnowledgeDocumentSummary[]>().promise)
      .mockResolvedValueOnce([{ ...document, favorite: true }])
    await renderRoute()
    await screen.findByText('项目说明')

    await user.click(screen.getByRole('button', { name: '收藏 项目说明' }))
    await user.click(screen.getByRole('tab', { name: '收藏' }))

    expect(calls.writes[0]?.aborted).toBe(false)
    await act(async () => {
      favorite.resolve({ ...document, favorite: true })
    })

    expect(
      await screen.findByRole('button', { name: '取消收藏 项目说明' }),
    ).toBeEnabled()
    expect(calls.readAborted).toHaveBeenCalledOnce()
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledTimes(3)
  })

  it('ignores a favorite error after switching resources', async () => {
    const user = userEvent.setup()
    const favorite = deferred<KnowledgeDocumentSummary>()
    const otherDocument = { ...document, id: 'doc-2', title: '其他资源文档' }
    apiMocks.setKnowledgeDocumentFavorite.mockReturnValueOnce(favorite.promise)
    const view = await renderWithProbeRouter(
      <TestWorkspace>
        <KnowledgePage sidebarCollapsed={false} onToggleSidebar={vi.fn()} />
      </TestWorkspace>,
    )
    await screen.findByText('项目说明')

    await user.click(screen.getByRole('button', { name: '收藏 项目说明' }))
    conversationState.scope = { ...testScope, userId: 'other', epoch: 2 }
    apiMocks.listKnowledgeDocuments.mockResolvedValueOnce([otherDocument])
    // Rerender with the provider's next resource, as navigation would.
    view.rerenderUi(
      <TestWorkspace>
        <KnowledgePage sidebarCollapsed={false} onToggleSidebar={vi.fn()} />
      </TestWorkspace>,
    )
    await screen.findByText('其他资源文档')
    const listCalls = apiMocks.listKnowledgeDocuments.mock.calls.length

    await act(async () => {
      favorite.reject(new Error('旧资源收藏失败'))
    })

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByText('其他资源文档')).toBeInTheDocument()
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledTimes(listCalls)
  })

  it('ignores a late response for an older search', async () => {
    vi.useFakeTimers()
    let resolveOld: (value: KnowledgeDocumentSummary[]) => void = () => {}
    apiMocks.listKnowledgeDocuments
      .mockResolvedValueOnce([document])
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveOld = resolve
          }),
      )
      .mockResolvedValueOnce([{ ...document, id: 'doc-2', title: '新结果' }])
    await renderRoute()
    await act(async () => {})
    const input = screen.getByRole('searchbox', { name: '搜索文档' })

    fireEvent.change(input, { target: { value: '旧词' } })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250)
    })
    fireEvent.change(input, { target: { value: '新词' } })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250)
    })
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(screen.getByText('新结果')).toBeInTheDocument()

    await act(async () => {
      resolveOld([{ ...document, title: '迟到结果' }])
    })
    expect(screen.getByText('新结果')).toBeInTheDocument()
    expect(screen.queryByText('迟到结果')).not.toBeInTheDocument()
  })
})

const TestWorkspace = withWorkspaceScope(() => conversationState.scope)

it('游客空库主动选择示例，重复点击只写一次', async () => {
  conversationState.scope = { ...testScope, kind: 'anonymous' }
  apiMocks.listKnowledgeDocuments.mockResolvedValue([])
  await renderRoute()
  fireEvent.click(await screen.findByRole('button', { name: '导入示例文档' }))
  const sky = await screen.findByRole('button', { name: /为什么天空是蓝色的/ })
  expect(apiMocks.importMarkdown).not.toHaveBeenCalled()
  fireEvent.click(sky)
  fireEvent.click(sky)
  await waitFor(() => expect(apiMocks.importMarkdown).toHaveBeenCalledOnce())
  expect(apiMocks.importMarkdown.mock.calls[0]![0].content).toContain('散射')
})

it('不同条件不借用行，返回相同条件立即展示缓存并静默核对', async () => {
  const user = userEvent.setup()
  const favorites = deferred<KnowledgeDocumentSummary[]>()
  const refresh = deferred<KnowledgeDocumentSummary[]>()
  apiMocks.listKnowledgeDocuments
    .mockResolvedValueOnce([document])
    .mockReturnValueOnce(favorites.promise)
    .mockReturnValueOnce(refresh.promise)
  await renderRoute()
  await screen.findByText(document.title)
  await user.click(screen.getByRole('tab', { name: '收藏' }))
  expect(screen.queryByText(document.title)).not.toBeInTheDocument()
  favorites.resolve([
    { ...document, id: 'b', title: '收藏结果', favorite: true },
  ])
  await screen.findByText('收藏结果')
  await user.click(screen.getByRole('tab', { name: '全部文档' }))
  expect(screen.getByText(document.title)).toBeInTheDocument()
  expect(screen.queryByText('收藏结果')).not.toBeInTheDocument()
  expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledTimes(3)
  refresh.resolve([{ ...document, title: '更新结果' }])
  await screen.findByText('更新结果')
})

it('删除后返回旧筛选不恢复已删除行，刷新失败保留其余结果', async () => {
  const user = userEvent.setup()
  const other = { ...document, id: 'b', title: '其他文档' }
  const favorite = { ...document, favorite: true }
  const refresh = deferred<KnowledgeDocumentSummary[]>()
  apiMocks.listKnowledgeDocuments
    .mockResolvedValueOnce([favorite, other])
    .mockResolvedValueOnce([favorite])
    .mockResolvedValueOnce([])
    .mockReturnValueOnce(refresh.promise)
  await renderRoute()
  await screen.findByText(other.title)
  await user.click(screen.getByRole('tab', { name: '收藏' }))
  await user.click(await screen.findByRole('button', { name: '删除 项目说明' }))
  await user.click(screen.getByRole('button', { name: '确认删除' }))
  await screen.findByText('暂无收藏')
  await user.click(screen.getByRole('tab', { name: '全部文档' }))
  expect(screen.getByText(other.title)).toBeInTheDocument()
  expect(screen.queryByText(document.title)).not.toBeInTheDocument()
  refresh.reject(new Error('刷新失败'))
  await screen.findByRole('alert')
  expect(screen.getByRole('button', { name: '打开 其他文档' })).toBeEnabled()
})

it('rolls back only the failed favorite while another succeeds', async () => {
  const a = deferred<KnowledgeDocumentSummary>(),
    b = deferred<KnowledgeDocumentSummary>()
  const other = { ...document, id: 'b', title: '乙' }
  apiMocks.listKnowledgeDocuments.mockResolvedValue([document, other])
  apiMocks.setKnowledgeDocumentFavorite
    .mockReturnValueOnce(a.promise)
    .mockReturnValueOnce(b.promise)
  await renderRoute()
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: '收藏 项目说明' }))
  await user.click(screen.getByRole('button', { name: '收藏 乙' }))
  expect(screen.getAllByRole('button', { name: /取消收藏 / })).toHaveLength(2)
  apiMocks.listKnowledgeDocuments.mockResolvedValue([
    document,
    { ...other, favorite: true },
  ])
  b.resolve({ ...other, favorite: true })
  await waitFor(() =>
    expect(screen.getByRole('button', { name: '取消收藏 乙' })).toBeEnabled(),
  )
  a.reject(new Error('失败'))
  await screen.findByRole('button', { name: '收藏 项目说明' })
  expect(screen.getByRole('button', { name: '取消收藏 乙' })).toBeEnabled()
})

it('首次读取失败可在原位重新请求', async () => {
  apiMocks.listKnowledgeDocuments.mockRejectedValueOnce(new Error('offline'))
  await renderRoute()
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: /重试|重新加载/ }))
  await waitFor(() =>
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledTimes(2),
  )
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
})
