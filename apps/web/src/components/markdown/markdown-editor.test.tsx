import { act, render, waitFor, fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { MarkdownEditor } from './markdown-editor'

const crepeState = vi.hoisted(() => ({
  next: {} as {
    createGate?: Promise<void>
    createError?: Error
    readonlyError?: Error
  },
  instances: [] as Array<{
    config: {
      root?: unknown
      defaultValue?: unknown
      features?: Record<string, boolean>
    }
    created: number
    destroyed: number
    setReadonly: ReturnType<typeof vi.fn>
    createGate?: Promise<void>
    createError?: Error
    destroyError?: Error
    readonlyError?: Error
    changeListener: ((markdown: string) => void) | null
    blurListener?: () => void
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

    config: {
      root?: unknown
      defaultValue?: unknown
      features?: Record<string, boolean>
    }
    created = 0
    destroyed = 0
    setReadonly = vi.fn(async (value: boolean) => {
      void value
      const state = this as unknown as { readonlyError?: Error }
      if (state.readonlyError) throw state.readonlyError
    })
    changeListener: ((markdown: string) => void) | null = null
    blurListener?: () => void
    pending?: string

    constructor(config: {
      root?: unknown
      defaultValue?: unknown
      features?: Record<string, boolean>
    }) {
      this.config = config
      Object.assign(this, crepeState.next)
      crepeState.next = {}
      crepeState.instances.push(this)
    }
    async create() {
      this.created += 1
      await Promise.resolve()
      const state = this as unknown as {
        createGate?: Promise<void>
        createError?: Error
      }
      if (state.createGate) await state.createGate
      if (state.createError) throw state.createError
    }
    async destroy() {
      this.destroyed += 1
      const state = this as unknown as { destroyError?: Error }
      if (state.destroyError) throw state.destroyError
    }
    on(
      fn: (api: {
        blur: (cb: () => void) => void
        flush: () => void
        markdownUpdated: (cb: (ctx: unknown, markdown: string) => void) => void
      }) => void,
    ) {
      fn({
        blur: cb => {
          this.blurListener = cb
        },
        flush: () => {
          if (this.pending !== undefined) this.changeListener?.(this.pending)
          this.pending = undefined
        },
        markdownUpdated: cb => {
          this.changeListener = markdown => cb(null, markdown)
        },
      })
      return this
    }
    getMarkdown() {
      return ''
    }
  },
}))

function latest() {
  const instance = crepeState.instances.at(-1)
  if (!instance) throw new Error('no crepe instance')
  return instance
}

async function createdEditor() {
  await act(async () => {})
  return latest()
}

beforeEach(() => {
  crepeState.instances.length = 0
  crepeState.next = {}
})

it('drops a disposed create before it starts', async () => {
  const view = render(
    <MarkdownEditor defaultValue="draft" onChange={vi.fn()} />,
  )
  view.unmount()
  await act(async () => {})
  expect(crepeState.instances).toHaveLength(0)
})

it.each(['resolve', 'reject'] as const)(
  'isolates late creation on document switch (%s)',
  async outcome => {
    const gate = Promise.withResolvers<void>()
    crepeState.next.createGate = gate.promise
    const change = vi.fn()
    const ready = vi.fn()
    const view = render(
      <MarkdownEditor
        key="a"
        defaultValue="A"
        onChange={change}
        onReadyChange={ready}
      />,
    )
    await act(async () => {})
    const first = latest()
    view.rerender(
      <MarkdownEditor
        key="b"
        defaultValue="B"
        onChange={change}
        onReadyChange={ready}
      />,
    )
    await act(async () => {})
    const second = latest()
    expect(first.destroyed).toBe(0)
    expect(first.config.root).not.toBeInTheDocument()
    await act(async () => {
      if (outcome === 'resolve') gate.resolve()
      else gate.reject(Error('old'))
    })
    first.changeListener?.('old')
    expect(change).not.toHaveBeenCalled()
    expect(first.destroyed).toBe(1)
    expect(second.config.root).toBeInTheDocument()
    expect(ready).toHaveBeenLastCalledWith(true)
    expect(screen.queryByRole('alert')).toBeNull()
  },
)

describe('MarkdownEditor', () => {
  it('reports pending edits on blur before the user can discard the draft', async () => {
    const onChange = vi.fn()
    render(
      <MarkdownEditor defaultValue="大纲" onChange={onChange} flushOnBlur />,
    )
    const editor = await createdEditor()
    editor.pending = ''
    editor.blurListener?.()
    expect(onChange).toHaveBeenCalledWith('')
  })

  it('creates crepe with the container and default value', async () => {
    render(<MarkdownEditor defaultValue="# 标题" onChange={() => {}} />)

    const instance = await createdEditor()
    expect(instance.created).toBe(1)
    expect(instance.config.defaultValue).toBe('# 标题')
    expect(instance.config.root).toBeInstanceOf(HTMLElement)
  })

  it('keeps the default Crepe features and read-only state', async () => {
    render(<MarkdownEditor defaultValue="" onChange={() => {}} />)

    const instance = await createdEditor()
    expect(instance.config.features).toBeUndefined()
    expect(instance.setReadonly).toHaveBeenCalledWith(false)
  })

  it('can disable the selection toolbar while keeping the slash menu', async () => {
    render(<MarkdownEditor defaultValue="" onChange={() => {}} hideToolbar />)

    await act(async () => {})

    expect(latest().config.features?.Toolbar).toBe(false)
    expect(latest().config.features?.BlockEdit).not.toBe(false)
  })

  it('disables Toolbar in minimal mode', async () => {
    render(<MarkdownEditor defaultValue="" onChange={() => {}} minimal />)

    await act(async () => {})

    expect(latest().config.features?.Toolbar).toBe(false)
  })

  it('disables BlockEdit in minimal mode', async () => {
    render(<MarkdownEditor defaultValue="" onChange={() => {}} minimal />)

    await act(async () => {})

    expect(latest().config.features?.BlockEdit).toBe(false)
  })

  it('sets read-only mode after creating Crepe', async () => {
    render(<MarkdownEditor defaultValue="" onChange={() => {}} readOnly />)

    await waitFor(() => {
      expect(latest().setReadonly).toHaveBeenCalledExactlyOnceWith(true)
    })
  })

  it('syncs read-only changes without rebuilding Crepe', async () => {
    const instanceCount = crepeState.instances.length
    const { rerender } = render(
      <MarkdownEditor defaultValue="" onChange={() => {}} />,
    )
    const instance = await createdEditor()

    rerender(<MarkdownEditor defaultValue="" onChange={() => {}} readOnly />)
    await waitFor(() =>
      expect(instance.setReadonly).toHaveBeenLastCalledWith(true),
    )
    expect(instance.created).toBe(1)
    expect(crepeState.instances).toHaveLength(instanceCount + 1)

    rerender(<MarkdownEditor defaultValue="" onChange={() => {}} />)
    await waitFor(() =>
      expect(instance.setReadonly).toHaveBeenLastCalledWith(false),
    )
    expect(instance.created).toBe(1)
    expect(crepeState.instances).toHaveLength(instanceCount + 1)
  })

  it('waits for create before applying readonly and skips late work after unmount', async () => {
    let resolveCreate!: () => void
    const gate = new Promise<void>(resolve => {
      resolveCreate = resolve
    })
    crepeState.next.createGate = gate
    const { unmount } = render(
      <MarkdownEditor defaultValue="" onChange={() => {}} readOnly />,
    )
    const instance = await createdEditor()
    expect(instance.setReadonly).not.toHaveBeenCalled()

    unmount()
    await act(async () => {
      resolveCreate()
    })
    expect(instance.destroyed).toBe(1)
    expect(instance.setReadonly).not.toHaveBeenCalled()
  })

  it('only reports readiness after successful creation and can retry locally', async () => {
    const ready = vi.fn()
    crepeState.next.createError = Error('failed')
    render(
      <MarkdownEditor
        defaultValue="draft"
        onChange={() => {}}
        onReadyChange={ready}
      />,
    )

    expect(await screen.findByRole('alert')).toBeVisible()
    expect(ready).not.toHaveBeenCalledWith(true)
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(ready).toHaveBeenCalledWith(true))
    expect(latest().config.defaultValue).toBe('draft')
  })
  it('applies readonly only after create resolves', async () => {
    let resolveCreate!: () => void
    crepeState.next.createGate = new Promise<void>(resolve => {
      resolveCreate = resolve
    })
    render(<MarkdownEditor defaultValue="" onChange={() => {}} readOnly />)
    const instance = await createdEditor()
    expect(instance.setReadonly).not.toHaveBeenCalled()

    await act(async () => {
      resolveCreate()
    })
    expect(instance.setReadonly).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('handles rejected lifecycle promises without invoking late readonly or change callbacks', async () => {
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      let rejectCreate!: (error: Error) => void
      const onChange = vi.fn()
      crepeState.next.createGate = new Promise<void>((_resolve, reject) => {
        rejectCreate = reject
      })
      const { unmount } = render(
        <MarkdownEditor defaultValue="" onChange={onChange} readOnly />,
      )
      const instance = await createdEditor()

      instance.destroyError = new Error('destroy failed')
      instance.readonlyError = new Error('readonly failed')
      unmount()
      await act(async () => {
        rejectCreate(new Error('create failed'))
      })
      instance.changeListener?.('late')
      expect(onChange).not.toHaveBeenCalled()
      expect(instance.setReadonly).not.toHaveBeenCalled()
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })

  it('handles readonly rejection while mounted', async () => {
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      crepeState.next.readonlyError = new Error('readonly failed')
      render(<MarkdownEditor defaultValue="" onChange={() => {}} readOnly />)
      const instance = await createdEditor()
      await act(async () => {})
      expect(instance.setReadonly).toHaveBeenCalledWith(true)
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })

  it('forwards markdown changes to onChange', async () => {
    const onChange = vi.fn()
    render(<MarkdownEditor defaultValue="" onChange={onChange} />)

    await act(async () => {})

    latest().changeListener?.('# 新内容')
    expect(onChange).toHaveBeenCalledWith('# 新内容')
  })

  it('destroys crepe on unmount', async () => {
    const { unmount } = render(
      <MarkdownEditor defaultValue="" onChange={() => {}} />,
    )
    const instance = await createdEditor()
    unmount()
    await act(async () => {})
    expect(instance.destroyed).toBe(1)
  })

  it('does not rebuild when onChange identity changes', async () => {
    const { rerender } = render(
      <MarkdownEditor defaultValue="x" onChange={() => {}} />,
    )
    const instance = await createdEditor()
    const onChange = vi.fn()
    rerender(<MarkdownEditor defaultValue="x" onChange={onChange} />)

    expect(instance.created).toBe(1)
    instance.changeListener?.('y')
    expect(onChange).toHaveBeenCalledWith('y')
  })
})

it('flushes pending code changes when focus leaves a nested editor', async () => {
  const onChange = vi.fn()
  render(<MarkdownEditor defaultValue="" onChange={onChange} flushOnBlur />)
  const instance = await createdEditor()
  const code = document.createElement('div')
  code.className = 'cm-content'
  const root = instance.config.root as HTMLElement
  root.append(code)
  instance.pending = 'latest code'
  code.dispatchEvent(new FocusEvent('blur'))
  expect(onChange).toHaveBeenCalledWith('latest code')
})

it('switches density without resetting the pending draft or Crepe', async () => {
  const onChange = vi.fn()
  const { rerender } = render(
    <MarkdownEditor defaultValue="first" onChange={onChange} flushOnBlur />,
  )
  const instance = await createdEditor()
  expect((instance.config.root as HTMLElement).parentElement).toHaveAttribute(
    'data-density',
    'comfortable',
  )
  instance.pending = 'edited'
  rerender(
    <MarkdownEditor
      defaultValue="other"
      onChange={onChange}
      density="compact"
      readOnly
      flushOnBlur
    />,
  )
  expect((instance.config.root as HTMLElement).parentElement).toHaveAttribute(
    'data-density',
    'compact',
  )
  expect(latest()).toBe(instance)
  instance.blurListener?.()
  expect(onChange).toHaveBeenCalledWith('edited')
})

it('flushes the pending editor input on demand without requiring blur', async () => {
  const ref = { current: null } as { current: { flush(): void } | null }
  const change = vi.fn()
  render(<MarkdownEditor ref={ref} defaultValue="正文" onChange={change} />)
  await act(async () => {})
  latest().pending = '正在编辑'
  ref.current!.flush()
  ref.current!.flush()
  expect(change).toHaveBeenCalledExactlyOnceWith('正在编辑')
})
