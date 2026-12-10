import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { MarkdownEditor } from './markdown-editor'

const crepeState = vi.hoisted(() => ({
  instances: [] as Array<{
    config: { root?: unknown; defaultValue?: unknown }
    created: number
    destroyed: number
    changeListener: ((markdown: string) => void) | null
  }>,
}))

vi.mock('@milkdown/crepe', () => ({
  Crepe: class {
    config: { root?: unknown; defaultValue?: unknown }
    created = 0
    destroyed = 0
    changeListener: ((markdown: string) => void) | null = null

    constructor(config: { root?: unknown; defaultValue?: unknown }) {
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
