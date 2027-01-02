import { getWorkspaceQueryClient } from '@/lib/workspace-query'
import { libraryOptions } from './library-query'
import { PageReadyContext } from '@/components/workspace/page-ready'
import { withWorkspaceScope } from '@/test/workspace-scope'
import { testScope } from '@/test/scope'
import {
  fireEvent,
  act,
  render,
  screen,
  within,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  useNavigate,
  useRouter,
} from '@tanstack/react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { KnowledgeDocumentDetail } from '@/lib/http/rpc-types'
import { ConversationApiError } from '@/lib/http/request'
import { DocumentPage } from './document-page'

const apiMocks = vi.hoisted(() => ({
  renameKnowledgeDocument: vi.fn(),
  setKnowledgeDocumentFavorite: vi.fn(),
  visitKnowledgeDocument: vi.fn(),
  updateKnowledgeDocument: vi.fn(),
}))
const conversationState = { scope: testScope }

vi.mock('@/features/knowledge-base/api', () => ({
  knowledgeApi: () => apiMocks,
}))
const edits = vi.hoisted(() => ({ pending: undefined as string | undefined }))
vi.mock('@/components/markdown/markdown-editor', async () => {
  const { useImperativeHandle, useEffect } = await import('react')
  return {
    MarkdownEditor: ({
      ref,
      defaultValue,
      onChange,
      readOnly,
      minimal,
      onReadyChange,
    }: {
      ref: React.Ref<{ flush(): void }>
      defaultValue: string
      onChange: (value: string) => void
      readOnly: boolean
      minimal: boolean
      onReadyChange?: (value: boolean) => void
    }) => {
      useEffect(() => {
        onReadyChange?.(!delayReady)
      }, [onReadyChange])
      useImperativeHandle(ref, () => ({
        flush() {
          if (edits.pending !== undefined) {
            onChange(edits.pending)
            edits.pending = undefined
          }
        },
      }))
      return (
        <textarea
          aria-label="文档正文"
          data-minimal={minimal}
          readOnly={readOnly}
          value={defaultValue}
          onChange={event => onChange(event.target.value)}
        />
      )
    },
  }
})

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
  const router = useRouter()
  return (
    <>
      <button type="button" onClick={() => router.history.back()}>
        浏览器后退
      </button>
      <button
        type="button"
        onClick={() =>
          navigate({
            to: '/knowledge/$documentId',
            params: { documentId: 'doc-2' },
          })
        }
      >
        打开新文档
      </button>
    </>
  )
}

async function renderRoute(
  entry = '/knowledge/doc-1',
  ready: (() => void) | null = null,
) {
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <Outlet />
        <NavigationProbe />
      </>
    ),
  })
  const listRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/knowledge',
    component: () => <div>知识库列表</div>,
  })
  const documentRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/knowledge/$documentId',
    component: DocumentRouteComponent,
  })
  function DocumentRouteComponent() {
    const { documentId } = documentRoute.useParams()
    return (
      <PageReadyContext.Provider value={ready}>
        <DocumentPage
          key={documentId}
          documentId={documentId}
          sidebarCollapsed={false}
          onToggleSidebar={vi.fn()}
        />
      </PageReadyContext.Provider>
    )
  }
  const routeTree = rootRoute.addChildren([listRoute, documentRoute])
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({
      initialEntries:
        entry === '/knowledge' ? ['/', '/knowledge', entry] : [entry],
    }),
  })
  const result = render(<RouterProvider router={router} />, {
    wrapper: TestWorkspace,
  })
  // TanStack 首轮匹配是异步 load 管线，等它提交后才能断言。
  await act(async () => {
    await router.load()
  })
  return {
    ...result,
    router,
    refreshScope: () => result.rerender(<RouterProvider router={router} />),
  }
}

let delayReady = false
beforeEach(() => {
  delayReady = false
  conversationState.scope = {
    ...testScope,
    signal: new AbortController().signal,
  }
  apiMocks.visitKnowledgeDocument.mockReset().mockResolvedValue(document)
  apiMocks.renameKnowledgeDocument.mockReset()
  apiMocks.setKnowledgeDocumentFavorite.mockReset()
  apiMocks.updateKnowledgeDocument.mockReset()
})

describe('KnowledgeDocumentRoute', () => {
  it('导航栏失焦保存名称，正文和导出内容保持不变', async () => {
    const user = userEvent.setup()
    const client = getWorkspaceQueryClient(conversationState.scope)
    const { queryKey } = libraryOptions(conversationState.scope, {
      tab: 'recent',
      sort: 'recent',
      query: '',
    })
    const { content, ...summary } = document
    client.setQueryData(queryKey, {
      documents: [summary],
      fullReadAt: Date.now(),
    })
    const updated = { ...document, title: '新版说明' }
    apiMocks.renameKnowledgeDocument.mockResolvedValue(updated)
    const urls = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:export')
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {})
    const { container } = await renderRoute()
    await screen.findByRole('textbox', { name: '文档正文' })
    const header = within(container.querySelector('header')!)
    expect(screen.queryByRole('heading', { name: document.title })).toBeNull()
    await user.click(header.getByRole('button', { name: /重命名 项目说明/ }))
    const input = header.getByRole('textbox')
    await user.clear(input)
    await user.type(input, '新版说明')
    await user.tab()
    expect(
      await header.findByRole('button', { name: /重命名 新版说明/ }),
    ).toBeEnabled()
    expect(client.getQueryData(queryKey)?.documents).toEqual([
      { ...summary, title: updated.title },
    ])
    expect(apiMocks.renameKnowledgeDocument).toHaveBeenCalledExactlyOnceWith(
      document.id,
      updated.title,
    )
    expect(screen.getByRole('textbox', { name: '文档正文' })).toHaveValue(
      content,
    )
    expect(apiMocks.updateKnowledgeDocument).not.toHaveBeenCalled()
    expect(apiMocks.visitKnowledgeDocument).toHaveBeenCalledOnce()
    await user.click(header.getByRole('button', { name: '导出为 Markdown' }))
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe(
      '新版说明.md',
    )
    expect(await (urls.mock.calls[0][0] as Blob).text()).toBe(document.content)
  })

  it('切换文档后忽略旧文档的重命名响应', async () => {
    const pending = Promise.withResolvers<KnowledgeDocumentDetail>()
    apiMocks.renameKnowledgeDocument.mockReturnValueOnce(pending.promise)
    await renderRoute()
    await userEvent.click(
      await screen.findByRole('button', { name: /重命名 项目说明/ }),
    )
    await userEvent.keyboard('改名{Enter}')
    expect(apiMocks.renameKnowledgeDocument).toHaveBeenCalledOnce()
    apiMocks.visitKnowledgeDocument.mockResolvedValue({
      ...document,
      id: 'doc-2',
      title: '另一篇',
    })
    await userEvent.click(screen.getByRole('button', { name: '打开新文档' }))
    await screen.findByRole('button', { name: /重命名 另一篇/ })
    await act(async () => pending.resolve({ ...document, title: '改名' }))
    expect(screen.getByRole('button', { name: /重命名 另一篇/ })).toBeEnabled()
  })

  it('visits and renders the document in readonly mode by default', async () => {
    const ready = vi.fn()
    await renderRoute(undefined, ready)
    await waitFor(() => expect(ready).toHaveBeenCalledOnce())
    expect(
      await screen.findByRole('textbox', { name: '文档正文' }),
    ).toHaveValue(document.content)
    expect(screen.getByRole('textbox', { name: '文档正文' })).toHaveAttribute(
      'readonly',
    )
    expect(screen.getByRole('textbox', { name: '文档正文' })).toHaveAttribute(
      'data-minimal',
      'true',
    )
    expect(apiMocks.visitKnowledgeDocument).toHaveBeenCalledWith('doc-1')
    expect(screen.getByRole('button', { name: '编辑' })).toBeInTheDocument()
  })

  it('编辑正文标题后按原文档名导出新正文，无需重新访问', async () => {
    const user = userEvent.setup()
    const urls = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:export')
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {})
    apiMocks.updateKnowledgeDocument.mockResolvedValue({
      ...document,
      content: '# 新内容',
    })
    await renderRoute()
    const action = { name: '导出为 Markdown' }
    await user.click(await screen.findByRole('button', action))
    expect(await (urls.mock.calls[0][0] as Blob).text()).toBe(document.content)
    await user.click(screen.getByRole('button', { name: '编辑' }))
    expect(screen.queryByRole('button', action)).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: '# 新内容' },
    })
    await user.click(screen.getByRole('button', { name: '保存' }))
    await user.click(await screen.findByRole('button', action))
    expect(click).toHaveBeenCalledTimes(2)
    expect((click.mock.contexts[1] as HTMLAnchorElement).download).toBe(
      '项目说明.md',
    )
    expect(await (urls.mock.calls[1][0] as Blob).text()).toBe('# 新内容')
    expect(apiMocks.visitKnowledgeDocument).toHaveBeenCalledTimes(1)
  })

  it('allows a failed download to be retried', async () => {
    const user = userEvent.setup()
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:export')
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementationOnce(() => {
        throw new Error('failed')
      })
      .mockImplementation(() => {})
    await renderRoute()
    const button = await screen.findByRole('button', {
      name: '导出为 Markdown',
    })
    await user.click(button)
    expect(screen.getByRole('alert')).toBeVisible()
    await user.click(button)
    expect(click).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('reloads a document by id on a direct or refreshed route', async () => {
    const first = await renderRoute('/knowledge/doc-2')
    expect(
      await screen.findByRole('textbox', { name: '文档正文' }),
    ).toHaveValue(document.content)
    expect(apiMocks.visitKnowledgeDocument).toHaveBeenCalledWith('doc-2')
    first.unmount()
    apiMocks.visitKnowledgeDocument.mockClear()
    await renderRoute('/knowledge/doc-2')
    expect(
      await screen.findByRole('textbox', { name: '文档正文' }),
    ).toHaveValue(document.content)
    expect(apiMocks.visitKnowledgeDocument).toHaveBeenCalledWith('doc-2')
  })

  it('shows an error and a way back when the document is missing or belongs to another resource', async () => {
    const user = userEvent.setup()
    apiMocks.visitKnowledgeDocument.mockRejectedValue(new Error('文档不存在'))
    await renderRoute()
    expect(await screen.findByRole('alert')).toHaveTextContent('文档不存在')
    expect(screen.queryByTestId('markdown-editor')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '返回' }))
    expect(screen.getByText('知识库列表')).toBeInTheDocument()
  })

  it('patches the draft and returns to readonly after a successful update', async () => {
    const user = userEvent.setup()
    apiMocks.updateKnowledgeDocument.mockResolvedValue({
      ...document,
      content: '# 新内容',
      title: '新内容',
    })
    await renderRoute()
    const editor = await screen.findByRole('textbox', { name: '文档正文' })
    await user.click(screen.getByRole('button', { name: '编辑' }))
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled()
    await user.clear(editor)
    await user.type(editor, '# 新内容')
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(apiMocks.updateKnowledgeDocument).toHaveBeenCalledWith(
      'doc-1',
      '# 新内容',
    )
    expect(
      await screen.findByRole('button', { name: '编辑' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '文档正文' })).toHaveAttribute(
      'readonly',
    )
  })

  it('disables every save-and-return action while the PATCH is pending', async () => {
    const user = userEvent.setup()
    let resolveUpdate!: (value: KnowledgeDocumentDetail) => void
    apiMocks.updateKnowledgeDocument.mockReturnValue(
      new Promise(resolve => {
        resolveUpdate = resolve
      }),
    )
    await renderRoute()
    const editor = await screen.findByRole('textbox', { name: '文档正文' })
    await user.click(screen.getByRole('button', { name: '编辑' }))
    await user.type(editor, '未保存')
    const saveButton = screen.getByRole('button', { name: '保存' })
    await user.click(screen.getByRole('button', { name: '返回' }))
    await user.click(screen.getByRole('button', { name: '保存并返回' }))

    const dialog = screen.getByRole('alertdialog')
    expect(
      within(dialog).getByRole('button', { name: '继续编辑' }),
    ).toBeDisabled()
    expect(
      within(dialog).getByRole('button', { name: '保存并返回' }),
    ).toBeDisabled()
    expect(
      within(dialog).getByRole('button', { name: '放弃更改' }),
    ).toBeDisabled()
    expect(saveButton).toHaveAttribute('aria-busy', 'true')
    expect(editor).toHaveAttribute('readonly')

    await user.click(within(dialog).getByRole('button', { name: '继续编辑' }))
    await user.click(within(dialog).getByRole('button', { name: '放弃更改' }))
    await user.keyboard('{Escape}')
    expect(dialog).toBeInTheDocument()
    expect(screen.queryByText('知识库列表')).not.toBeInTheDocument()
    expect(apiMocks.updateKnowledgeDocument).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolveUpdate({ ...document, content: `${document.content}未保存` })
    })
    expect(await screen.findByText('知识库列表')).toBeInTheDocument()
  })

  it('shows a save-and-return failure inside the dialog and retries through the route', async () => {
    const user = userEvent.setup()
    apiMocks.updateKnowledgeDocument
      .mockRejectedValueOnce(new Error('保存失败'))
      .mockResolvedValueOnce({
        ...document,
        content: `${document.content}未保存`,
      })
    await renderRoute()
    const editor = await screen.findByRole('textbox', { name: '文档正文' })
    await user.click(screen.getByRole('button', { name: '编辑' }))
    await user.type(editor, '未保存')
    await user.click(screen.getByRole('button', { name: '返回' }))
    await user.click(screen.getByRole('button', { name: '保存并返回' }))

    const dialog = screen.getByRole('alertdialog')
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      '保存失败',
    )
    expect(screen.queryByText('知识库列表')).not.toBeInTheDocument()
    expect(
      within(dialog).getByRole('button', { name: '保存并返回' }),
    ).toBeEnabled()
    await user.click(within(dialog).getByRole('button', { name: '保存并返回' }))

    expect(await screen.findByText('知识库列表')).toBeInTheDocument()
    expect(apiMocks.updateKnowledgeDocument).toHaveBeenCalledTimes(2)
  })

  it('does not intercept browser back with unsaved changes', async () => {
    const user = userEvent.setup()
    await renderRoute('/knowledge')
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
    await renderRoute()
    await user.click(await screen.findByRole('button', { name: '编辑' }))
    await user.click(screen.getByRole('button', { name: '打开新文档' }))

    expect(
      await screen.findByRole('button', { name: '编辑' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '文档正文' })).toHaveAttribute(
      'readonly',
    )
  })

  it('keeps the new document open when the unmounted page receives a late save 404', async () => {
    const user = userEvent.setup()
    const next = { ...document, id: 'doc-2', content: '# 新文档' }
    apiMocks.visitKnowledgeDocument
      .mockResolvedValueOnce(document)
      .mockResolvedValueOnce(next)
    let rejectSave!: (error: Error) => void
    apiMocks.updateKnowledgeDocument.mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectSave = reject
      }),
    )
    await renderRoute()
    await user.click(await screen.findByRole('button', { name: '编辑' }))
    await user.type(screen.getByRole('textbox'), '修改')
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(apiMocks.updateKnowledgeDocument).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: '打开新文档' }))
    expect(await screen.findByRole('textbox')).toHaveValue(next.content)

    await act(async () => {
      rejectSave(new ConversationApiError('Document not found', 404))
    })
    expect(screen.queryByRole('textbox')).toHaveValue(next.content)
  })

  it('ignores a late visit response after the route id changes', async () => {
    const user = userEvent.setup()
    let resolveOld!: (value: KnowledgeDocumentDetail) => void
    apiMocks.visitKnowledgeDocument
      .mockReturnValueOnce(
        new Promise(resolve => {
          resolveOld = resolve
        }),
      )
      .mockResolvedValueOnce({ ...document, id: 'doc-2', content: '# 新文档' })
    await renderRoute()
    await user.click(screen.getByRole('button', { name: '打开新文档' }))
    expect(
      await screen.findByRole('textbox', { name: '文档正文' }),
    ).toHaveValue('# 新文档')
    await act(async () => {
      resolveOld({ ...document, content: '# 迟到正文' })
    })
    expect(screen.getByRole('textbox', { name: '文档正文' })).toHaveValue(
      '# 新文档',
    )
  })
})

const TestWorkspace = withWorkspaceScope(() => conversationState.scope)

it.each([
  [0, null],
  [400, 1],
  [401, 2],
] as const)(
  'estimates reading time for %i characters and omits invalid dates',
  async (count, minutes) => {
    apiMocks.visitKnowledgeDocument.mockResolvedValue({
      ...document,
      updatedAt: 'invalid',
      content: ' 文 '.repeat(count),
    })
    await renderRoute()
    expect(
      await screen.findByRole('button', { name: '重命名 ' + document.title }),
    ).toBeVisible()
    expect(screen.queryByText(/更新于/)).toBeNull()
    if (minutes)
      expect(screen.getByText(new RegExp(minutes + ' 分钟'))).toBeVisible()
    else expect(screen.queryByText(/分钟/)).toBeNull()
    expect(screen.getByRole('button', { name: '收起会话栏' })).toBeEnabled()
  },
)

it('serializes favorites, ignores the returned body, and recovers from a failed removal', async () => {
  const user = userEvent.setup()
  const pending = Promise.withResolvers<KnowledgeDocumentDetail>()
  apiMocks.setKnowledgeDocumentFavorite
    .mockReturnValueOnce(pending.promise)
    .mockRejectedValueOnce(new Error('暂时离线'))
  await renderRoute()
  await user.dblClick(await screen.findByRole('button', { name: '收藏文档' }))
  expect(await screen.findByRole('button', { name: '取消收藏' })).toBeDisabled()
  expect(apiMocks.setKnowledgeDocumentFavorite).toHaveBeenCalledExactlyOnceWith(
    'doc-1',
    true,
  )
  expect(screen.getByRole('button', { name: '编辑' })).toBeDisabled()
  await act(async () =>
    pending.resolve({ ...document, favorite: true, content: '错误的正文' }),
  )
  await user.click(screen.getByRole('button', { name: '取消收藏' }))
  expect(apiMocks.setKnowledgeDocumentFavorite).toHaveBeenLastCalledWith(
    'doc-1',
    false,
  )
  expect(await screen.findByRole('alert')).toHaveTextContent('暂时离线')
  expect(screen.getByRole('button', { name: '取消收藏' })).toBeEnabled()
  await user.click(screen.getByRole('button', { name: '编辑' }))
  expect(screen.getByRole('textbox')).toHaveValue(document.content)
  expect(screen.getByRole('button', { name: '保存' })).toBeDisabled()
})

it.each([403, 404])(
  'leaves the document when favorite returns %i',
  async status => {
    apiMocks.setKnowledgeDocumentFavorite.mockRejectedValue(
      new ConversationApiError('missing', status),
    )
    await renderRoute()
    await userEvent.click(
      await screen.findByRole('button', { name: '收藏文档' }),
    )
    expect(await screen.findByText('知识库列表')).toBeVisible()
  },
)

it.each(['identity', 'document'])(
  'ignores a late favorite on changing %s',
  async mode => {
    const pending = Promise.withResolvers<KnowledgeDocumentDetail>()
    apiMocks.setKnowledgeDocumentFavorite.mockReturnValue(pending.promise)
    const view = await renderRoute()
    await userEvent.click(
      await screen.findByRole('button', { name: '收藏文档' }),
    )
    apiMocks.visitKnowledgeDocument.mockResolvedValue({
      ...document,
      content: 'next',
    })
    if (mode === 'identity') {
      conversationState.scope = { ...testScope, userId: 'other', epoch: 2 }
      view.refreshScope()
    } else
      await userEvent.click(screen.getByRole('button', { name: '打开新文档' }))
    await screen.findByDisplayValue('next')
    await act(async () => pending.resolve({ ...document, favorite: true }))
    expect(screen.getByRole('button', { name: '收藏文档' })).toBeEnabled()
    expect(screen.getByRole('textbox')).toHaveValue('next')
  },
)

it.each(['ctrlKey', 'metaKey'])(
  'flushes once on %s+S and ignores composition, clean state and repeat',
  async mod => {
    const pending = Promise.withResolvers<KnowledgeDocumentDetail>()
    apiMocks.updateKnowledgeDocument.mockReturnValue(pending.promise)
    await renderRoute()
    await userEvent.click(await screen.findByRole('button', { name: '编辑' }))
    const key = (extra = {}) =>
      fireEvent.keyDown(window, { key: 's', [mod]: true, ...extra })
    key()
    edits.pending = '最后一次修改'
    key({ isComposing: true })
    expect(apiMocks.updateKnowledgeDocument).not.toHaveBeenCalled()
    key()
    key({ repeat: true })
    expect(apiMocks.updateKnowledgeDocument).toHaveBeenCalledExactlyOnceWith(
      'doc-1',
      '最后一次修改',
    )
    await act(async () =>
      pending.resolve({ ...document, content: '最后一次修改' }),
    )
    expect(screen.getByRole('textbox')).toHaveAttribute('readonly')
  },
)

it('cancels without leaving the document, forgets discarded edits and does not save through a dialog', async () => {
  const user = userEvent.setup()
  await renderRoute()
  const original = await screen.findByRole('textbox')
  const edit = () => user.click(screen.getByRole('button', { name: '编辑' }))
  const cancel = () => user.click(screen.getByRole('button', { name: '取消' }))
  await edit()
  await cancel()
  expect(original).toHaveAttribute('readonly')
  await edit()
  edits.pending = '未提交'
  await cancel()
  fireEvent.keyDown(window, { key: 's', ctrlKey: true })
  await user.click(screen.getByRole('button', { name: '继续编辑' }))
  expect(original).toHaveValue('未提交')
  await cancel()
  await user.click(screen.getByRole('button', { name: '放弃更改' }))
  await edit()
  expect(screen.getByRole('textbox')).not.toBe(original)
  expect(screen.getByRole('textbox')).toHaveValue(document.content)
  expect(apiMocks.updateKnowledgeDocument).not.toHaveBeenCalled()
})

it('retries a failed save on cancel and stays on the current document', async () => {
  apiMocks.updateKnowledgeDocument
    .mockRejectedValueOnce(new Error('失败'))
    .mockResolvedValueOnce({ ...document, content: '新正文' })
  await renderRoute()
  await userEvent.click(await screen.findByRole('button', { name: '编辑' }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '新正文' } })
  await userEvent.click(screen.getByRole('button', { name: '取消' }))
  const dialog = screen.getByRole('alertdialog')
  const save = within(dialog).getByRole('button', { name: '保存更改' })
  await userEvent.click(save)
  expect(await within(dialog).findByRole('alert')).toBeVisible()
  await userEvent.click(save)
  expect(screen.getByRole('textbox')).toHaveValue('新正文')
  expect(screen.getByRole('textbox')).toHaveAttribute('readonly')
})

it('ignores a late save after a change of workspace', async () => {
  const pending = Promise.withResolvers<KnowledgeDocumentDetail>()
  apiMocks.updateKnowledgeDocument.mockReturnValue(pending.promise)
  const view = await renderRoute()
  await userEvent.click(await screen.findByRole('button', { name: '编辑' }))
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: '旧工作区' },
  })
  fireEvent.keyDown(window, { key: 's', metaKey: true })
  expect(apiMocks.updateKnowledgeDocument).toHaveBeenCalledTimes(1)
  conversationState.scope = { ...testScope, userId: 'other', epoch: 2 }
  apiMocks.visitKnowledgeDocument.mockResolvedValue({
    ...document,
    content: '新工作区',
  })
  view.refreshScope()
  await screen.findByDisplayValue('新工作区')
  await act(async () => pending.resolve({ ...document, content: '旧工作区' }))
  expect(screen.getByRole('textbox')).toHaveValue('新工作区')
})

it('blocks button and shortcut writes while editor is still initializing', async () => {
  delayReady = true
  await renderRoute()
  const input = await screen.findByRole('textbox', { name: '文档正文' })
  fireEvent.click(screen.getByRole('button', { name: '编辑' }))
  fireEvent.change(input, { target: { value: 'draft' } })
  fireEvent.keyDown(window, { key: 's', ctrlKey: true })
  expect(apiMocks.updateKnowledgeDocument).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: '保存' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: '返回' }))
  expect(screen.getByRole('button', { name: '保存并返回' })).toBeDisabled()
})

it('keeps the latest A after A B A visits', async () => {
  const user = userEvent.setup()
  const old = Promise.withResolvers<KnowledgeDocumentDetail>()
  const visit = apiMocks.visitKnowledgeDocument
  visit
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce({ ...document, id: 'doc-2', content: 'B' })
    .mockResolvedValue({ ...document, content: 'current A' })
  await renderRoute()
  await waitFor(() => expect(visit).toHaveBeenCalled())
  await user.click(screen.getByRole('button', { name: '打开新文档' }))
  expect(await screen.findByRole('textbox')).toHaveValue('B')
  await user.click(screen.getByRole('button', { name: '浏览器后退' }))
  await waitFor(() =>
    expect(screen.getByRole('textbox')).toHaveValue('current A'),
  )
  await user.click(screen.getByRole('button', { name: '编辑' }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'edited' } })
  await act(async () => old.resolve(document))
  expect(screen.getByRole('textbox')).toHaveValue('edited')
  expect(visit.mock.calls.map(([id]) => id)).toEqual([
    'doc-1',
    'doc-2',
    'doc-1',
  ])
})

it.each(['success', '404'])(
  'ignores a late visit %s for the same document ID after switching accounts',
  async outcome => {
    const first = Promise.withResolvers<KnowledgeDocumentDetail>()
    const visit = apiMocks.visitKnowledgeDocument
    visit
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue({ ...document, content: '新账号正文' })
    const view = await renderRoute()
    await waitFor(() => expect(visit).toHaveBeenCalledTimes(1))

    conversationState.scope = {
      ...testScope,
      userId: 'other',
      epoch: 2,
      signal: new AbortController().signal,
    }
    view.refreshScope()
    await screen.findByDisplayValue('新账号正文')
    await userEvent.click(screen.getByRole('button', { name: '编辑' }))
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: '新账号草稿' },
    })
    await act(async () => {
      if (outcome === '404')
        first.reject(new ConversationApiError('Document not found', 404))
      else first.resolve({ ...document, content: '旧账号正文' })
    })
    expect(view.router.state.location.pathname).toBe('/knowledge/doc-1')
    expect(screen.getByRole('textbox')).toHaveValue('新账号草稿')
    expect(screen.getByRole('button', { name: '保存' })).toBeEnabled()
    expect(visit.mock.calls.map(([id]) => id)).toEqual(['doc-1', 'doc-1'])
  },
)

it('keeps a concurrent confirmed rename when visit resolves late', async () => {
  const pending = Promise.withResolvers<KnowledgeDocumentDetail>()
  apiMocks.visitKnowledgeDocument.mockReturnValueOnce(pending.promise)
  await renderRoute()
  await waitFor(() =>
    expect(apiMocks.visitKnowledgeDocument).toHaveBeenCalledOnce(),
  )
  const { confirmMetadata } = await import('./document-metadata')
  act(() =>
    confirmMetadata(conversationState.scope, document.id, { title: '新名称' }),
  )
  expect(screen.queryByText('新名称')).toBeNull()
  pending.resolve(document)
  await screen.findByRole('button', { name: /重命名 新名称/ })
  expect(screen.getByRole('textbox', { name: '文档正文' })).toHaveValue(
    document.content,
  )
})

it('首次读取失败可在原位重新请求', async () => {
  apiMocks.visitKnowledgeDocument.mockRejectedValueOnce(new Error('offline'))
  await renderRoute()
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: /重试|重新加载/ }))
  await waitFor(() =>
    expect(apiMocks.visitKnowledgeDocument).toHaveBeenCalledTimes(2),
  )
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
})

it('保存失败后能复制最近一次编辑的正文', async () => {
  const user = userEvent.setup()
  apiMocks.updateKnowledgeDocument.mockRejectedValueOnce(new Error('offline'))
  await renderRoute()
  const editor = await screen.findByRole('textbox', { name: '文档正文' })
  await user.click(screen.getByRole('button', { name: '编辑' }))
  await user.type(editor, 'draft')
  await user.click(screen.getByRole('button', { name: '保存' }))
  await screen.findByRole('alert')
  await user.type(editor, ' more')
  await user.click(screen.getByRole('button', { name: '复制内容' }))
  expect(await navigator.clipboard.readText()).toBe(
    document.content + 'draft more',
  )
})
