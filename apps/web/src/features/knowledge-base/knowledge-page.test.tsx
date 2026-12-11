import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { KnowledgeDocumentSummary } from '@/features/knowledge-base/api'
import { KnowledgeRoute } from './knowledge-page'

const apiMocks = vi.hoisted(() => ({
  listKnowledgeDocuments: vi.fn(),
  setKnowledgeDocumentFavorite: vi.fn(),
  deleteKnowledgeDocument: vi.fn(),
}))

const conversationState = vi.hoisted(() => ({ resourceId: 'resource-1' }))

vi.mock('@/features/knowledge-base/api', () => apiMocks)
vi.mock('@/features/chat/conversations-provider', () => ({
  useConversations: () => conversationState,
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

function renderRoute(collapsed = false, onToggleSidebar = vi.fn()) {
  render(
    <MemoryRouter>
      <KnowledgeRoute
        sidebarCollapsed={collapsed}
        onToggleSidebar={onToggleSidebar}
      />
    </MemoryRouter>,
  )
  return onToggleSidebar
}

beforeEach(() => {
  vi.useRealTimers()
  conversationState.resourceId = 'resource-1'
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
  it('loads all documents for the provider resourceId and renders the page header', async () => {
    renderRoute()

    expect(await screen.findByText('项目说明')).toBeInTheDocument()
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledWith('resource-1', {
      tab: 'recent',
      query: '',
      sort: 'recent',
    })
    expect(
      within(screen.getByTestId('chat-header')).getByText('知识库'),
    ).toBeInTheDocument()
    expect(screen.queryByText('占位 · 后续实现')).not.toBeInTheDocument()
  })

  it('expands the sidebar from a collapsed header', async () => {
    const user = userEvent.setup()
    const onToggleSidebar = renderRoute(true)

    await user.click(screen.getByRole('button', { name: '展开会话栏' }))
    expect(onToggleSidebar).toHaveBeenCalledTimes(1)
  })

  it('requests favorites immediately and created sorting immediately', async () => {
    const user = userEvent.setup()
    renderRoute()
    await screen.findByText('项目说明')
    apiMocks.listKnowledgeDocuments.mockClear()

    await user.click(screen.getByRole('tab', { name: '收藏' }))
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenLastCalledWith(
      'resource-1',
      {
        tab: 'favorites',
        query: '',
        sort: 'recent',
      },
    )
    await user.selectOptions(
      screen.getByRole('combobox', { name: '排序方式' }),
      'created',
    )
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenLastCalledWith(
      'resource-1',
      {
        tab: 'favorites',
        query: '',
        sort: 'created',
      },
    )
  })

  it('debounces search by 250ms', async () => {
    vi.useFakeTimers()
    renderRoute()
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
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledWith('resource-1', {
      tab: 'recent',
      query: '合同',
      sort: 'recent',
    })
  })

  it('updates a row after favoriting', async () => {
    const user = userEvent.setup()
    renderRoute()
    await screen.findByText('项目说明')
    apiMocks.listKnowledgeDocuments.mockResolvedValue([
      { ...document, favorite: true },
    ])

    await user.click(screen.getByRole('button', { name: '收藏 项目说明' }))
    expect(
      await screen.findByRole('button', { name: '取消收藏 项目说明' }),
    ).toBeInTheDocument()
    expect(apiMocks.setKnowledgeDocumentFavorite).toHaveBeenCalledWith(
      'resource-1',
      'doc-1',
      true,
    )
  })

  it('confirms deletion, cancels without a request and removes the row on confirmation', async () => {
    const user = userEvent.setup()
    renderRoute()
    await screen.findByText('项目说明')

    await user.click(screen.getByRole('button', { name: '删除 项目说明' }))
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '取消' }))
    expect(apiMocks.deleteKnowledgeDocument).not.toHaveBeenCalled()
    expect(screen.getByText('项目说明')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '删除 项目说明' }))
    apiMocks.listKnowledgeDocuments.mockResolvedValue([])
    await user.click(screen.getByRole('button', { name: '确认删除' }))
    await waitFor(() =>
      expect(screen.queryByText('项目说明')).not.toBeInTheDocument(),
    )
    expect(apiMocks.deleteKnowledgeDocument).toHaveBeenCalledWith(
      'resource-1',
      'doc-1',
    )
  })

  it('reloads after favoriting so an older in-flight list cannot restore stale data', async () => {
    const user = userEvent.setup()
    const olderList = deferred<KnowledgeDocumentSummary[]>()
    const updated = { ...document, favorite: true }
    apiMocks.listKnowledgeDocuments
      .mockResolvedValueOnce([document])
      .mockReturnValueOnce(olderList.promise)
      .mockResolvedValueOnce([updated])
    renderRoute()
    await screen.findByText('项目说明')
    await user.selectOptions(
      screen.getByRole('combobox', { name: '排序方式' }),
      'created',
    )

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
    renderRoute()
    await screen.findByText('项目说明')
    await user.selectOptions(
      screen.getByRole('combobox', { name: '排序方式' }),
      'created',
    )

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

  it('disables same-row actions until a delayed favorite response completes', async () => {
    const user = userEvent.setup()
    const favorite = deferred<KnowledgeDocumentSummary>()
    apiMocks.setKnowledgeDocumentFavorite.mockReturnValueOnce(favorite.promise)
    apiMocks.listKnowledgeDocuments
      .mockResolvedValueOnce([document])
      .mockResolvedValue([{ ...document, favorite: true }])
    renderRoute()
    await screen.findByText('项目说明')

    await user.click(screen.getByRole('button', { name: '收藏 项目说明' }))
    expect(screen.getByRole('button', { name: '收藏 项目说明' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '删除 项目说明' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: '删除 项目说明' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '收藏 项目说明' }))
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
    renderRoute()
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

  it('ignores a favorite result after switching tabs', async () => {
    const user = userEvent.setup()
    const favorite = deferred<KnowledgeDocumentSummary>()
    apiMocks.setKnowledgeDocumentFavorite.mockReturnValueOnce(favorite.promise)
    apiMocks.listKnowledgeDocuments
      .mockResolvedValueOnce([document])
      .mockResolvedValueOnce([document])
    renderRoute()
    await screen.findByText('项目说明')

    await user.click(screen.getByRole('button', { name: '收藏 项目说明' }))
    await user.click(screen.getByRole('tab', { name: '收藏' }))
    await act(async () => {
      favorite.resolve({ ...document, favorite: true })
    })

    expect(
      screen.getByRole('button', { name: '收藏 项目说明' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: '取消收藏 项目说明' }),
    ).not.toBeInTheDocument()
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledTimes(2)
  })

  it('ignores a favorite error after switching resources', async () => {
    const user = userEvent.setup()
    const favorite = deferred<KnowledgeDocumentSummary>()
    const otherDocument = { ...document, id: 'doc-2', title: '其他资源文档' }
    apiMocks.setKnowledgeDocumentFavorite.mockReturnValueOnce(favorite.promise)
    const { rerender } = render(
      <MemoryRouter>
        <KnowledgeRoute sidebarCollapsed={false} onToggleSidebar={vi.fn()} />
      </MemoryRouter>,
    )
    await screen.findByText('项目说明')

    await user.click(screen.getByRole('button', { name: '收藏 项目说明' }))
    conversationState.resourceId = 'resource-2'
    apiMocks.listKnowledgeDocuments.mockResolvedValueOnce([otherDocument])
    // Rerender with the provider's next resource, as navigation would.
    rerender(
      <MemoryRouter>
        <KnowledgeRoute sidebarCollapsed={false} onToggleSidebar={vi.fn()} />
      </MemoryRouter>,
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
    renderRoute()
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
    expect(screen.getByText('新结果')).toBeInTheDocument()

    await act(async () => {
      resolveOld([{ ...document, title: '迟到结果' }])
    })
    expect(screen.getByText('新结果')).toBeInTheDocument()
    expect(screen.queryByText('迟到结果')).not.toBeInTheDocument()
  })
})
