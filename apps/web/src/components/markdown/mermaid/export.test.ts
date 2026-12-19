import { expect, it, vi } from 'vitest'
import { downloadDiagram } from './export'
it('exports source or the exact displayed SVG without invoking the engine', async () => {
  const urls = vi.spyOn(URL, 'createObjectURL')
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(() => {})
  const svg = '<svg/>'
  await downloadDiagram('mmd', 'source')
  await downloadDiagram('svg', 'source', { svg, width: 1, height: 1 })
  expect(click).toHaveBeenCalledTimes(2)
  expect(await (urls.mock.calls[0][0] as Blob).text()).toBe('source')
  expect(await (urls.mock.calls[1][0] as Blob).text()).toBe(svg)
  await expect(downloadDiagram('png', 'source')).rejects.toThrow()
})
