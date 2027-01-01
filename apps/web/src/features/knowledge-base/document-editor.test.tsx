import { useState } from 'react'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { preloadMarkdownEditor } from '@/components/markdown/async-markdown-editor'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { KnowledgeDocumentDetail } from '@/lib/http/rpc-types'
import { DocumentEditor, type DocumentEditorProps } from './document-editor'

const crepeState = vi.hoisted(() => ({
  instances: [] as Array<{
    setReadonly: ReturnType<typeof vi.fn>
    change: ((markdown: string) => void) | null
    blur?: () => void
    pending?: string
  }>,
}))

vi.mock('@milkdown/crepe', () => ({
  Crepe: class {
    static Feature = {
      Toolbar: 'Toolbar',
      BlockEdit: 'BlockEdit',
      CodeMirror: 'CodeMirror',
    }
    editor = { action: vi.fn() }
    setReadonly = vi.fn().mockResolvedValue(undefined)
    change: ((markdown: string) => void) | null = null
    blur?: () => void
    pending?: string
    constructor() {
      crepeState.instances.push(this)
    }
    async create() {}
    async destroy() {}
    on(
      fn: (api: {
        blur: (cb: () => void) => void
        flush: () => void
        markdownUpdated: (cb: (ctx: unknown, markdown: string) => void) => void
      }) => void,
    ) {
      fn({
        blur: cb => {
          this.blur = cb
        },
        flush: () => {
          if (this.pending !== undefined) this.change?.(this.pending)
        },
        markdownUpdated: cb => {
          this.change = markdown => cb(null, markdown)
        },
      })
    }
  },
}))

const document: KnowledgeDocumentDetail = {
  id: 'doc-1',
  title: '项目说明',
  content: '# 项目说明\n\n原文',
  favorite: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  lastAccessedAt: '2026-01-02T00:00:00.000Z',
}

function Harness({
  update = vi.fn().mockResolvedValue(undefined),
  back = vi.fn(),
}: {
  update?: (content: string) => Promise<void>
  back?: () => void
}) {
  const [draft, setDraft] = useState(document.content)
  const [isEditing, setIsEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const dirty = draft !== document.content

  const save = async (content: string, returnAfter: boolean) => {
    setSaving(true)
    setError(null)
    try {
      await update(content)
      setDraft(content)
      setIsEditing(false)
      setConfirmOpen(false)
      if (returnAfter) back()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSaving(false)
    }
  }

  const props: DocumentEditorProps = {
    navigation: {
      sidebarCollapsed: false,
      onToggleSidebar: vi.fn(),
      reserveTrafficLights: false,
    },
    metadataPending: false,
    onRename: vi.fn(),
    onToggleFavorite: vi.fn(),
    document,
    draft,
    isEditing,
    dirty,
    saving,
    error,
    confirmOpen,
    onExport: vi.fn(),
    onEdit: () => setIsEditing(true),
    onChange: setDraft,
    onCopyDraft: async () => {},
    onUpdate: () => void save(draft, false),
    onBack: () => (dirty && isEditing ? setConfirmOpen(true) : back()),
    onContinueEditing: () => setConfirmOpen(false),
    onDiscard: () => {
      setDraft(document.content)
      setConfirmOpen(false)
      back()
    },
    editorReady: true,
    onReadyChange: vi.fn(),
    editorRef: null,
    editorSession: 0,
    cancelling: false,
    onCancel: vi.fn(),
    onConfirmSave: () => void save(draft, true),
  }
  return <DocumentEditor {...props} />
}

function change(markdown: string) {
  act(() => {
    crepeState.instances.at(-1)?.change?.(markdown)
  })
}

beforeAll(preloadMarkdownEditor)

beforeEach(() => {
  crepeState.instances.length = 0
})

describe('DocumentEditor', () => {
  it('starts readonly with an edit action', async () => {
    render(<Harness />)
    expect(screen.getByRole('button', { name: '编辑' })).toBeEnabled()
    expect(
      screen.queryByRole('button', { name: '保存' }),
    ).not.toBeInTheDocument()
    await act(async () => {})
    expect(crepeState.instances.at(-1)?.setReadonly).toHaveBeenCalledWith(true)
  })

  it('enables update only while the draft differs from the saved content', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: '编辑' }))
    const update = screen.getByRole('button', { name: '保存' })
    expect(update).toBeDisabled()
    change('# 项目说明\n\n修改')
    expect(update).toBeEnabled()
    change(document.content)
    expect(update).toBeDisabled()
    await act(async () => {})
    expect(crepeState.instances.at(-1)?.setReadonly).toHaveBeenLastCalledWith(
      false,
    )
  })

  it('patches the changed draft and returns to readonly', async () => {
    const user = userEvent.setup()
    const update = vi.fn().mockResolvedValue(undefined)
    render(<Harness update={update} />)
    await user.click(screen.getByRole('button', { name: '编辑' }))
    change('# 新标题')
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(update).toHaveBeenCalledWith('# 新标题')
    expect(
      await screen.findByRole('button', { name: '编辑' }),
    ).toBeInTheDocument()
  })

  it('continues editing without losing the draft', async () => {
    const user = userEvent.setup()
    const back = vi.fn()
    render(<Harness back={back} />)
    await user.click(screen.getByRole('button', { name: '编辑' }))
    change('# 未保存')
    await user.click(screen.getByRole('button', { name: '返回' }))
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '继续编辑' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(back).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '保存' })).toBeEnabled()
  })

  it('discards the draft and returns without patching', async () => {
    const user = userEvent.setup()
    const update = vi.fn()
    const back = vi.fn()
    render(<Harness update={update} back={back} />)
    await user.click(screen.getByRole('button', { name: '编辑' }))
    change('# 未保存')
    await user.click(screen.getByRole('button', { name: '返回' }))
    await user.click(screen.getByRole('button', { name: '放弃更改' }))
    expect(update).not.toHaveBeenCalled()
    expect(back).toHaveBeenCalledTimes(1)
  })

  it('saves before returning when requested', async () => {
    const user = userEvent.setup()
    const update = vi.fn().mockResolvedValue(undefined)
    const back = vi.fn()
    render(<Harness update={update} back={back} />)
    await user.click(screen.getByRole('button', { name: '编辑' }))
    change('# 保存后返回')
    await user.click(screen.getByRole('button', { name: '返回' }))
    await user.click(screen.getByRole('button', { name: '保存并返回' }))
    expect(update).toHaveBeenCalledWith('# 保存后返回')
    expect(back).toHaveBeenCalledTimes(1)
    expect(update.mock.invocationCallOrder[0]).toBeLessThan(
      back.mock.invocationCallOrder[0]!,
    )
  })

  it('shows update errors and stays on the page', async () => {
    const user = userEvent.setup()
    const back = vi.fn()
    render(
      <Harness
        update={vi.fn().mockRejectedValue(new Error('保存失败'))}
        back={back}
      />,
    )
    await user.click(screen.getByRole('button', { name: '编辑' }))
    change('# 未保存')
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('保存失败')
    expect(back).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '保存' })).toBeEnabled()
  })

  it('stays in the editor with an error when save-and-return fails', async () => {
    const user = userEvent.setup()
    const back = vi.fn()
    render(
      <Harness
        update={vi.fn().mockRejectedValue(new Error('保存失败'))}
        back={back}
      />,
    )
    await user.click(screen.getByRole('button', { name: '编辑' }))
    change('# 未保存')
    await user.click(screen.getByRole('button', { name: '返回' }))
    await user.click(screen.getByRole('button', { name: '保存并返回' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('保存失败')
    expect(back).not.toHaveBeenCalled()
    // Keep the confirmation open so the failed save can be retried.
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '保存并返回' })).toBeEnabled()
  })

  it('does not intercept back when there are no changes', async () => {
    const user = userEvent.setup()
    const back = vi.fn()
    render(<Harness back={back} />)
    await user.click(screen.getByRole('button', { name: '返回' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(back).toHaveBeenCalledTimes(1)
  })
})

it('submits the pending edit on blur before the save action', async () => {
  const update = vi.fn().mockResolvedValue(undefined)
  const user = userEvent.setup()
  render(<Harness update={update} />)
  await user.click(screen.getByRole('button', { name: '编辑' }))
  change('old')
  const editor = crepeState.instances.at(-1)!
  editor.pending = 'latest'
  act(() => editor.blur?.())
  await user.click(screen.getByRole('button', { name: '保存' }))
  expect(update).toHaveBeenCalledWith('latest')
})
