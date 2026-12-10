import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { KnowledgeDocumentDetail } from '@/lib/knowledge-base-api'
import { KnowledgeDocumentRoute } from './knowledge-document-route'

const apiMocks = vi.hoisted(() => ({
  visitKnowledgeDocument: vi.fn(),
  updateKnowledgeDocument: vi.fn(),
}))
const conversationState = vi.hoisted(() => ({ resourceId: 'resource-1' }))

vi.mock('@/lib/knowledge-base-api', () => apiMocks)
vi.mock('./conversations-provider', () => ({
  useConversations: () => conversationState,
}))
vi.mock('@/components/knowledge-doc/markdown-editor', () => ({
  MarkdownEditor: ({ defaultValue, onChange, readOnly, minimal }: {
    defaultValue: string
    onChange: (value: string) => void
    readOnly: boolean
    minimal: boolean
  }) => (
    <textarea
      aria-label="文档正文"
      data-minimal={minimal}
      readOnly={readOnly}
      value={defaultValue}
      onChange={event => onChange(event.target.value)}
    />
  ),
}))

const document: KnowledgeDocumentDetail = {
  id: 'doc-1',
  title: '项目说明',
  content: '# 项目说明\n\n正文',
  favorite: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  lastAccessedAt: '2026-01-02T00:00:00.000Z',
}

function NavigationProbe() {
  const navigate = useNavigate()
  return (
    <>
      <button type="button" onClick={() => navigate(-1)}>浏览器后退</button>
      <button type="button" onClick={() => navigate('/knowledge/doc-2')}>打开新文档</button>
    </>
  )
}

function renderRoute(entry = '/knowledge/doc-1') {
  return render(
    <MemoryRouter initialEntries={entry === '/knowledge' ? ['/', '/knowledge', entry] : [entry]}>
      <Routes>
        <Route
          path="/knowledge/:documentId"
          element={<KnowledgeDocumentRoute sidebarCollapsed={false} onToggleSidebar={vi.fn()} />}
        />
        <Route path="/knowledge" element={<div>知识库列表</div>} />
      </Routes>
      <NavigationProbe />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  conversationState.resourceId = 'resource-1'
  apiMocks.visitKnowledgeDocument.mockReset().mockResolvedValue(document)
  apiMocks.updateKnowledgeDocument.mockReset()
})

describe('KnowledgeDocumentRoute', () => {
  it('visits and renders the document in readonly mode by default', async () => {
    renderRoute()
    expect(await screen.findByRole('textbox', { name: '文档正文' })).toHaveValue(document.content)
    expect(screen.getByRole('textbox', { name: '文档正文' })).toHaveAttribute('readonly')
    expect(screen.getByRole('textbox', { name: '文档正文' })).toHaveAttribute('data-minimal', 'true')
    expect(apiMocks.visitKnowledgeDocument).toHaveBeenCalledWith('resource-1', 'doc-1')
    expect(screen.getByRole('button', { name: '编辑' })).toBeInTheDocument()
  })

  it('reloads a document by id on a direct or refreshed route', async () => {
    const first = renderRoute('/knowledge/doc-2')
    expect(await screen.findByRole('textbox', { name: '文档正文' })).toHaveValue(document.content)
    expect(apiMocks.visitKnowledgeDocument).toHaveBeenCalledWith('resource-1', 'doc-2')
    first.unmount()
    apiMocks.visitKnowledgeDocument.mockClear()
    renderRoute('/knowledge/doc-2')
    expect(await screen.findByRole('textbox', { name: '文档正文' })).toHaveValue(document.content)
    expect(apiMocks.visitKnowledgeDocument).toHaveBeenCalledWith('resource-1', 'doc-2')
  })

  it('shows an error and a way back when the document is missing or belongs to another resource', async () => {
    const user = userEvent.setup()
    apiMocks.visitKnowledgeDocument.mockRejectedValue(new Error('文档不存在'))
    renderRoute()
    expect(await screen.findByRole('alert')).toHaveTextContent('文档不存在')
    expect(screen.queryByTestId('markdown-editor')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '返回' }))
    expect(screen.getByText('知识库列表')).toBeInTheDocument()
  })

  it('patches the draft and returns to readonly after a successful update', async () => {
    const user = userEvent.setup()
    apiMocks.updateKnowledgeDocument.mockResolvedValue({ ...document, content: '# 新内容', title: '新内容' })
    renderRoute()
    const editor = await screen.findByRole('textbox', { name: '文档正文' })
    await user.click(screen.getByRole('button', { name: '编辑' }))
    expect(screen.getByRole('button', { name: '更新' })).toBeDisabled()
    await user.clear(editor)
    await user.type(editor, '# 新内容')
    await user.click(screen.getByRole('button', { name: '更新' }))
    expect(apiMocks.updateKnowledgeDocument).toHaveBeenCalledWith('resource-1', 'doc-1', '# 新内容')
    expect(await screen.findByRole('button', { name: '编辑' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '文档正文' })).toHaveAttribute('readonly')
  })

  it('does not intercept browser back with unsaved changes', async () => {
    const user = userEvent.setup()
    renderRoute('/knowledge')
    await user.click(screen.getByRole('button', { name: '打开新文档' }))
    await user.click(await screen.findByRole('button', { name: '编辑' }))
    await user.type(screen.getByRole('textbox', { name: '文档正文' }), '未保存')
    await user.click(screen.getByRole('button', { name: '浏览器后退' }))
    expect(screen.getByText('知识库列表')).toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('opens another document in readonly mode after editing the previous one', async () => {
    const user = userEvent.setup()
    apiMocks.visitKnowledgeDocument
      .mockResolvedValueOnce(document)
      .mockResolvedValueOnce({ ...document, id: 'doc-2', content: '# 新文档' })
    renderRoute()
    await user.click(await screen.findByRole('button', { name: '编辑' }))
    await user.click(screen.getByRole('button', { name: '打开新文档' }))

    expect(await screen.findByRole('button', { name: '编辑' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '文档正文' })).toHaveAttribute('readonly')
  })

  it('ignores a late visit response after the route id changes', async () => {
    const user = userEvent.setup()
    let resolveOld!: (value: KnowledgeDocumentDetail) => void
    apiMocks.visitKnowledgeDocument
      .mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve }))
      .mockResolvedValueOnce({ ...document, id: 'doc-2', content: '# 新文档' })
    renderRoute()
    await user.click(screen.getByRole('button', { name: '打开新文档' }))
    expect(await screen.findByRole('textbox', { name: '文档正文' })).toHaveValue('# 新文档')
    await act(async () => { resolveOld({ ...document, content: '# 迟到正文' }) })
    expect(screen.getByRole('textbox', { name: '文档正文' })).toHaveValue('# 新文档')
  })
})
