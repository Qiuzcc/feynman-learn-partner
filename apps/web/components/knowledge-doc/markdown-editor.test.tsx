import { render, waitFor } from '@testing-library/react'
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
    changeListener: ((markdown: string) => void) | null
  }>,
}))

vi.mock('@milkdown/crepe', () => ({
  Crepe: class {
    static Feature = { Toolbar: 'Toolbar', BlockEdit: 'BlockEdit' }

    config: {
      root?: unknown
      defaultValue?: unknown
      features?: Record<string, boolean>
    }
    created = 0
    destroyed = 0
    setReadonly = vi.fn().mockResolvedValue(undefined)
    changeListener: ((markdown: string) => void) | null = null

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
    }
    async destroy() {
      this.destroyed += 1
    }
    on(
      fn: (api: {
        markdownUpdated: (cb: (ctx: unknown, markdown: string) => void) => void
      }) => void,
    ) {
      fn({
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

  it('disables Toolbar in minimal mode', () => {
    render(
      <MarkdownEditor defaultValue="" onChange={() => {}} minimal />,
    )

    expect(latest().config.features?.Toolbar).toBe(false)
  })

  it('disables BlockEdit in minimal mode', () => {
    render(
      <MarkdownEditor defaultValue="" onChange={() => {}} minimal />,
    )

    expect(latest().config.features?.BlockEdit).toBe(false)
  })

  it('sets read-only mode after creating Crepe', async () => {
    render(
      <MarkdownEditor defaultValue="" onChange={() => {}} readOnly />,
    )

    await waitFor(() => {
      expect(latest().setReadonly).toHaveBeenCalledExactlyOnceWith(true)
    })
  })

  it('syncs read-only changes without rebuilding Crepe', () => {
    const instanceCount = crepeState.instances.length
    const { rerender } = render(
      <MarkdownEditor defaultValue="" onChange={() => {}} />,
    )
    const instance = latest()

    rerender(
      <MarkdownEditor defaultValue="" onChange={() => {}} readOnly />,
    )
    expect(instance.setReadonly).toHaveBeenLastCalledWith(true)
    expect(instance.created).toBe(1)
    expect(crepeState.instances).toHaveLength(instanceCount + 1)

    rerender(<MarkdownEditor defaultValue="" onChange={() => {}} />)
    expect(instance.setReadonly).toHaveBeenLastCalledWith(false)
    expect(instance.created).toBe(1)
    expect(crepeState.instances).toHaveLength(instanceCount + 1)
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
