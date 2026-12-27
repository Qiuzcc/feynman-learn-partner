import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type { KnowledgeDocumentSummary } from '@/lib/http/rpc-types'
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
    onRename: vi.fn(),
    onDelete: vi.fn(),
    ...overrides,
  }
  render(<DocumentList {...props} />)
  return props
}

describe('DocumentList', () => {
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

  it('已收藏行可感知选中状态，键盘操作不会打开文档', async () => {
    const user = userEvent.setup()
    const saved = { ...document, favorite: true }
    const onOpen = vi.fn()
    const props = renderList({ documents: [saved], onOpen })
    const star = screen.getByRole('button', { name: /取消收藏/, pressed: true })
    star.focus()
    await user.keyboard('{Enter}')
    expect(props.onToggleFavorite).toHaveBeenCalledWith(saved)
    await user.click(screen.getByRole('button', { name: /删除/ }))
    expect(props.onDelete).toHaveBeenCalledWith(saved)
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('等待写入只锁定同行操作，长标题可用键盘打开', async () => {
    const other = { ...document, id: 'doc-2', title: '阅读笔记'.repeat(50) }
    const onOpen = vi.fn()
    renderList({
      documents: [document, other],
      onOpen,
      pendingDocumentIds: new Set([document.id]),
    })
    expect(
      screen.getByRole('button', { name: '收藏 项目说明', pressed: false }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: '重命名 项目说明' }),
    ).toBeDisabled()
    expect(screen.getByRole('button', { name: '删除 项目说明' })).toBeDisabled()
    expect(
      screen.getByRole('button', {
        name: '收藏 ' + other.title,
        pressed: false,
      }),
    ).toBeEnabled()
    expect(
      screen.getByRole('button', { name: '删除 ' + other.title }),
    ).toBeEnabled()
    screen.getByRole('button', { name: '打开 ' + other.title }).focus()
    await userEvent.keyboard('{Enter}')
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(other)
  })

  it.each(['recent', 'created'] as const)(
    '名称旁时间跟随 %s 排序，独立时间列保留原值',
    sort => {
      renderList({ sort })
      const [name, created, visited] = screen.getAllByRole('cell')
      const timestamp = (cell: HTMLElement) =>
        within(cell).getByRole('time').getAttribute('datetime')
      expect(timestamp(name)).toBe(
        sort === 'created' ? document.createdAt : document.lastAccessedAt,
      )
      expect(timestamp(created)).toBe(document.createdAt)
      expect(timestamp(visited)).toBe(document.lastAccessedAt)
    },
  )

  it('invokes row actions without bubbling to a parent row handler', async () => {
    const user = userEvent.setup()
    const parentClick = vi.fn()
    const props = {
      onToggleFavorite: vi.fn(),
      onRename: vi.fn(),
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
          onRename={props.onRename}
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

  it('收藏内搜索无结果时只清除关键词并回焦', async () => {
    const user = userEvent.setup()
    const props = renderList({
      documents: [],
      tab: 'favorites',
      query: '合同',
      sort: 'created',
    })
    await user.click(screen.getByRole('button', { name: '清空搜索' }))
    expect(props.onQueryChange).toHaveBeenCalledWith('')
    expect(props.onTabChange).not.toHaveBeenCalled()
    expect(props.onSortChange).not.toHaveBeenCalled()
    expect(screen.getByRole('searchbox')).toHaveFocus()
  })

  it('从空收藏返回全部不改变排序', async () => {
    const props = renderList({
      documents: [],
      tab: 'favorites',
      sort: 'created',
    })
    await userEvent.click(screen.getByRole('button', { name: '查看全部文档' }))
    expect(props.onTabChange).toHaveBeenCalledWith('recent')
    expect(props.onSortChange).not.toHaveBeenCalled()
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
        onRename={vi.fn()}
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
        onRename={vi.fn()}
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
        onRename={vi.fn()}
        onDelete={vi.fn()}
      />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('加载失败')
  })
})
