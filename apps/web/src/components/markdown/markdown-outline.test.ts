import { expect, it, vi } from 'vitest'
import { waitFor } from '@testing-library/react'
import { observeHeadings, type MarkdownHeading } from './markdown-outline'

it('indexes duplicate top-level headings in order, retaining targets across edits and disconnecting cleanly', async () => {
  const root = document.createElement('div')
  root.innerHTML =
    '<div class="milkdown"><div class="ProseMirror"><h2>第一节</h2><blockquote><h3>引用</h3></blockquote><pre># code</pre><h3>章节</h3><h3>章节</h3></div></div>'
  const emit = vi.fn<(headings: MarkdownHeading[]) => void>()
  const stop = observeHeadings(root, emit)
  const latest = () => emit.mock.calls.at(-1)![0]
  await waitFor(() =>
    expect(latest().map(i => i.text)).toEqual(['第一节', '章节', '章节']),
  )
  const [, a, b] = latest()
  expect(a.key).not.toEqual(b.key)
  b.element.textContent = '改名'
  await waitFor(() => expect(latest()[2].text).toBe('改名'))
  expect(latest()[2].key).toBe(b.key)
  stop()
  emit.mockClear()
  a.element.remove()
  await new Promise(resolve => requestAnimationFrame(resolve))
  expect(emit).not.toHaveBeenCalled()
})
