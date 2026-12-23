import { afterEach, expect, it, vi } from 'vitest'
import { downloadMarkdown } from './download-markdown'

afterEach(() => {
  vi.useRealTimers()
})

it('downloads the original UTF-8 Markdown under a safe filename', async () => {
  vi.useFakeTimers()
  const urls = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:doc')
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(() => {})
  const content = '中文 📝\r\n\r\n    code  \n'
  downloadMarkdown({ title: '问答/笔记:1?.MD', content })
  const link = click.mock.contexts[0] as HTMLAnchorElement
  expect(link.download).toBe('问答_笔记_1_.md')
  expect(link.href).toBe('blob:doc')
  const blob = urls.mock.calls[0][0] as Blob
  expect(blob.type).toBe('text/markdown;charset=utf-8')
  expect(await blob.text()).toBe(content)
  expect(revoke).not.toHaveBeenCalled()
  vi.runAllTimers()
  expect(revoke).toHaveBeenCalledWith('blob:doc')
})

it('handles empty, reserved and long titles', () => {
  vi.useFakeTimers()
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:doc')
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(() => {})
  for (const title of [' ... ', 'CON', '📚'.repeat(100)]) {
    downloadMarkdown({ title, content: 'text' })
  }
  const names = (click.mock.contexts as HTMLAnchorElement[]).map(
    link => link.download,
  )
  expect(names[0]).toBe('未命名文档.md')
  expect(names[1]).toBe('_CON.md')
  expect(names[2]).toMatch(/^(📚)+\.md$/u)
  expect(new TextEncoder().encode(names[2]).length).toBeLessThanOrEqual(255)
  vi.runAllTimers()
})

it('releases the temporary URL even if the download fails', () => {
  vi.useFakeTimers()
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:failed')
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
    throw new Error('failed')
  })
  expect(() => downloadMarkdown({ title: '示例', content: 'text' })).toThrow()
  vi.runAllTimers()
  expect(revoke).toHaveBeenCalledWith('blob:failed')
})
