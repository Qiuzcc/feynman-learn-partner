import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type { KnowledgeDocumentSummary } from '@/features/knowledge-base/api'
import { DocumentList } from './document-list'

const document: KnowledgeDocumentSummary = {
  id: 'doc-1',
  title: '项目说明',
  favorite: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  lastAccessedAt: '2026-01-02T00:00:00.000Z',
}

function renderList(
  overrides: Partial<Parameters<typeof DocumentList>[0]> = {},
) {
  const props = {
    documents: [document],
    tab: 'recent' as const,
    query: '',
    sort: 'recent' as const,
    loading: false,
    error: null,
    onTabChange: vi.fn(),
    onQueryChange: vi.fn(),
    onSortChange: vi.fn(),
    onToggleFavorite: vi.fn(),
    onDelete: vi.fn(),
    ...overrides,
  }
  render(<DocumentList {...props} />)
  return props
}

describe('DocumentList', () => {
  it('renders tabs, search, result count and title/created/recent-accessed columns', () => {
    renderList()

    expect(screen.getByRole('tab', { name: '最近' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(screen.getByRole('tab', { name: '收藏' })).toBeInTheDocument()
    expect(
      screen.getByRole('searchbox', { name: '搜索文档' }),
    ).toBeInTheDocument()
    expect(screen.getByText('1 个文档')).toBeInTheDocument()
    const table = screen.getByRole('table')
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map(cell => cell.textContent),
    ).toEqual(['标题', '创建时间', '最近访问', '操作'])
    const row = within(table).getByRole('row', { name: /项目说明/ })
    expect(within(row).getByText('项目说明')).toBeInTheDocument()
    expect(
      within(row).getByRole('button', { name: '收藏 项目说明' }),
    ).toBeInTheDocument()
    expect(
      within(row).getByRole('button', { name: '删除 项目说明' }),
    ).toBeInTheDocument()
    expect(within(row).queryByRole('img')).not.toBeInTheDocument()
  })

  it('opens a document when its title is clicked', async () => {
    const user = userEvent.setup()
    const onOpen = vi.fn()
    renderList({ onOpen })

    await user.click(screen.getByRole('button', { name: '打开 项目说明' }))

    expect(onOpen).toHaveBeenCalledWith(document)
  })

  it('emits tab, search and sort changes', async () => {
    const user = userEvent.setup()
    const props = renderList()

    await user.click(screen.getByRole('tab', { name: '收藏' }))
    expect(props.onTabChange).toHaveBeenCalledWith('favorites')

    fireEvent.change(screen.getByRole('searchbox', { name: '搜索文档' }), {
      target: { value: '合同' },
    })
    expect(props.onQueryChange).toHaveBeenCalledWith('合同')

    await user.selectOptions(
      screen.getByRole('combobox', { name: '排序方式' }),
      'created',
    )
    expect(props.onSortChange).toHaveBeenCalledWith('created')
  })

  it('marks the row-end favorite button for an existing favorite', () => {
    renderList({ documents: [{ ...document, favorite: true }] })

    expect(
      screen.getByRole('button', { name: '取消收藏 项目说明' }),
    ).toBeInTheDocument()
  })

  it('invokes row actions without bubbling to a parent row handler', async () => {
    const user = userEvent.setup()
    const parentClick = vi.fn()
    const props = {
      onToggleFavorite: vi.fn(),
      onDelete: vi.fn(),
    }
    render(
      <div onClick={parentClick}>
        <DocumentList
          documents={[document]}
          tab="recent"
          query=""
          sort="recent"
          loading={false}
          error={null}
          onTabChange={vi.fn()}
          onQueryChange={vi.fn()}
          onSortChange={vi.fn()}
          onToggleFavorite={props.onToggleFavorite}
          onDelete={props.onDelete}
        />
      </div>,
    )

    await user.click(screen.getByRole('button', { name: '收藏 项目说明' }))
    await user.click(screen.getByRole('button', { name: '删除 项目说明' }))
    expect(props.onToggleFavorite).toHaveBeenCalledWith(document)
    expect(props.onDelete).toHaveBeenCalledWith(document)
    expect(parentClick).not.toHaveBeenCalled()
  })

  it('shows loading, empty and error states', () => {
    const { rerender } = render(
      <DocumentList
        documents={[]}
        tab="recent"
        query=""
        sort="recent"
        loading
        error={null}
        onTabChange={vi.fn()}
        onQueryChange={vi.fn()}
        onSortChange={vi.fn()}
        onToggleFavorite={vi.fn()}
        onDelete={vi.fn()}
      />,
    )
    expect(screen.getByRole('status')).toHaveTextContent('正在加载文档')

    rerender(
      <DocumentList
        documents={[]}
        tab="recent"
        query="没有结果"
        sort="recent"
        loading={false}
        error={null}
        onTabChange={vi.fn()}
        onQueryChange={vi.fn()}
        onSortChange={vi.fn()}
        onToggleFavorite={vi.fn()}
        onDelete={vi.fn()}
      />,
    )
    expect(screen.getByText('没有找到匹配的文档')).toBeInTheDocument()

    rerender(
      <DocumentList
        documents={[]}
        tab="recent"
        query=""
        sort="recent"
        loading={false}
        error="加载失败"
        onTabChange={vi.fn()}
        onQueryChange={vi.fn()}
        onSortChange={vi.fn()}
        onToggleFavorite={vi.fn()}
        onDelete={vi.fn()}
      />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('加载失败')
  })
})
