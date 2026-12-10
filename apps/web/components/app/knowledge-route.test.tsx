import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { KnowledgeDocumentSummary } from '@/lib/knowledge-base-api'
import { KnowledgeRoute } from './knowledge-route'

const apiMocks = vi.hoisted(() => ({
  listKnowledgeDocuments: vi.fn(),
  setKnowledgeDocumentFavorite: vi.fn(),
  deleteKnowledgeDocument: vi.fn(),
}))

vi.mock('@/lib/knowledge-base-api', () => apiMocks)
vi.mock('./conversations-provider', () => ({
  useConversations: () => ({ resourceId: 'resource-1' }),
}))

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
      <KnowledgeRoute sidebarCollapsed={collapsed} onToggleSidebar={onToggleSidebar} />
    </MemoryRouter>,
  )
  return onToggleSidebar
}

beforeEach(() => {
  vi.useRealTimers()
  for (const mock of Object.values(apiMocks)) mock.mockReset()
  apiMocks.listKnowledgeDocuments.mockResolvedValue([document])
  apiMocks.setKnowledgeDocumentFavorite.mockResolvedValue({ ...document, favorite: true })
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
      tab: 'recent', query: '', sort: 'recent',
    })
    expect(within(screen.getByTestId('chat-header')).getByText('知识库')).toBeInTheDocument()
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
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenLastCalledWith('resource-1', {
      tab: 'favorites', query: '', sort: 'recent',
    })
    await user.selectOptions(screen.getByRole('combobox', { name: '排序方式' }), 'created')
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenLastCalledWith('resource-1', {
      tab: 'favorites', query: '', sort: 'created',
    })
  })

  it('debounces search by 250ms', async () => {
    vi.useFakeTimers()
    renderRoute()
    await act(async () => {})
    apiMocks.listKnowledgeDocuments.mockClear()

    fireEvent.change(screen.getByRole('searchbox', { name: '搜索文档' }), {
      target: { value: '合同' },
    })
    await act(async () => { await vi.advanceTimersByTimeAsync(249) })
    expect(apiMocks.listKnowledgeDocuments).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledWith('resource-1', {
      tab: 'recent', query: '合同', sort: 'recent',
    })
  })

  it('updates a row after favoriting', async () => {
    const user = userEvent.setup()
    renderRoute()
    await screen.findByText('项目说明')

    await user.click(screen.getByRole('button', { name: '收藏 项目说明' }))
    expect(await screen.findByRole('button', { name: '取消收藏 项目说明' })).toBeInTheDocument()
    expect(apiMocks.setKnowledgeDocumentFavorite).toHaveBeenCalledWith('resource-1', 'doc-1', true)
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
    await user.click(screen.getByRole('button', { name: '确认删除' }))
    await waitFor(() => expect(screen.queryByText('项目说明')).not.toBeInTheDocument())
    expect(apiMocks.deleteKnowledgeDocument).toHaveBeenCalledWith('resource-1', 'doc-1')
  })

  it('ignores a late response for an older search', async () => {
    vi.useFakeTimers()
    let resolveOld: (value: KnowledgeDocumentSummary[]) => void = () => {}
    apiMocks.listKnowledgeDocuments
      .mockResolvedValueOnce([document])
      .mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve }))
      .mockResolvedValueOnce([{ ...document, id: 'doc-2', title: '新结果' }])
    renderRoute()
    await act(async () => {})
    const input = screen.getByRole('searchbox', { name: '搜索文档' })

    fireEvent.change(input, { target: { value: '旧词' } })
    await act(async () => { await vi.advanceTimersByTimeAsync(250) })
    fireEvent.change(input, { target: { value: '新词' } })
    await act(async () => { await vi.advanceTimersByTimeAsync(250) })
    expect(screen.getByText('新结果')).toBeInTheDocument()

    await act(async () => { resolveOld([{ ...document, title: '迟到结果' }]) })
    expect(screen.getByText('新结果')).toBeInTheDocument()
    expect(screen.queryByText('迟到结果')).not.toBeInTheDocument()
  })
})
