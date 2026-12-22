import { act, render, waitFor, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { MarkdownEditor } from './markdown-editor'

const crepeState = vi.hoisted(() => ({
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

describe('MarkdownEditor', () => {
  it('reports pending edits on blur before the user can discard the draft', () => {
    const onChange = vi.fn()
    render(
      <MarkdownEditor defaultValue="大纲" onChange={onChange} flushOnBlur />,
    )
    const editor = latest()
    editor.pending = ''
    editor.blurListener?.()
    expect(onChange).toHaveBeenCalledWith('')
  })

  it('creates crepe with the container and default value', async () => {
    render(<MarkdownEditor defaultValue="# 标题" onChange={() => {}} />)

    const instance = latest()
    expect(instance.created).toBe(1)
    expect(instance.config.defaultValue).toBe('# 标题')
    expect(instance.config.root).toBeInstanceOf(HTMLElement)
  })

  it('keeps the default Crepe features and read-only state', () => {
    render(<MarkdownEditor defaultValue="" onChange={() => {}} />)

    const instance = latest()
    expect(instance.config.features).toBeUndefined()
    expect(instance.setReadonly).not.toHaveBeenCalled()
  })

  it('can disable the selection toolbar while keeping the slash menu', () => {
    render(<MarkdownEditor defaultValue="" onChange={() => {}} hideToolbar />)

    expect(latest().config.features?.Toolbar).toBe(false)
    expect(latest().config.features?.BlockEdit).not.toBe(false)
  })

  it('disables Toolbar in minimal mode', () => {
    render(<MarkdownEditor defaultValue="" onChange={() => {}} minimal />)

    expect(latest().config.features?.Toolbar).toBe(false)
  })

  it('disables BlockEdit in minimal mode', () => {
    render(<MarkdownEditor defaultValue="" onChange={() => {}} minimal />)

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
    const instance = latest()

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
    const { unmount } = render(
      <MarkdownEditor defaultValue="" onChange={() => {}} readOnly />,
    )
    const instance = latest()
    instance.createGate = gate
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
    render(
      <MarkdownEditor
        defaultValue="draft"
        onChange={() => {}}
        onReadyChange={ready}
      />,
    )
    latest().createError = Error('failed')
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(ready).not.toHaveBeenCalledWith(true)
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(ready).toHaveBeenCalledWith(true))
    expect(latest().config.defaultValue).toBe('draft')
  })
  it('applies readonly only after create resolves', async () => {
    let resolveCreate!: () => void
    render(<MarkdownEditor defaultValue="" onChange={() => {}} readOnly />)
    const instance = latest()
    instance.createGate = new Promise<void>(resolve => {
      resolveCreate = resolve
    })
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
      const { unmount } = render(
        <MarkdownEditor defaultValue="" onChange={onChange} readOnly />,
      )
      const instance = latest()
      instance.createGate = new Promise<void>((_resolve, reject) => {
        rejectCreate = reject
      })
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
      render(<MarkdownEditor defaultValue="" onChange={() => {}} readOnly />)
      const instance = latest()
      instance.readonlyError = new Error('readonly failed')
      await act(async () => {})
      expect(instance.setReadonly).toHaveBeenCalledWith(true)
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })

  it('forwards markdown changes to onChange', () => {
    const onChange = vi.fn()
    render(<MarkdownEditor defaultValue="" onChange={onChange} />)

    latest().changeListener?.('# 新内容')
    expect(onChange).toHaveBeenCalledWith('# 新内容')
  })

  it('destroys crepe on unmount', () => {
    const { unmount } = render(
      <MarkdownEditor defaultValue="" onChange={() => {}} />,
    )
    const instance = latest()
    unmount()
    expect(instance.destroyed).toBe(1)
  })

  it('does not rebuild when onChange identity changes', () => {
    const { rerender } = render(
      <MarkdownEditor defaultValue="x" onChange={() => {}} />,
    )
    const instance = latest()
    const onChange = vi.fn()
    rerender(<MarkdownEditor defaultValue="x" onChange={onChange} />)

    expect(instance.created).toBe(1)
    instance.changeListener?.('y')
    expect(onChange).toHaveBeenCalledWith('y')
  })
})

it('flushes pending code changes when focus leaves a nested editor', () => {
  const onChange = vi.fn()
  render(<MarkdownEditor defaultValue="" onChange={onChange} flushOnBlur />)
  const instance = latest()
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
  const instance = latest()
  expect(instance.config.root).toHaveAttribute('data-density', 'comfortable')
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
  expect(instance.config.root).toHaveAttribute('data-density', 'compact')
  expect(latest()).toBe(instance)
  instance.blurListener?.()
  expect(onChange).toHaveBeenCalledWith('edited')
})

it('flushes the pending editor input on demand without requiring blur', () => {
  const ref = { current: null } as { current: { flush(): void } | null }
  const change = vi.fn()
  render(<MarkdownEditor ref={ref} defaultValue="正文" onChange={change} />)
  latest().pending = '正在编辑'
  ref.current!.flush()
  ref.current!.flush()
  expect(change).toHaveBeenCalledExactlyOnceWith('正在编辑')
})
