import { it, expect } from 'vitest'
import { renderDiagram } from './engine'
it('renders a real diagram for each theme with Chinese labels and arrows', async () => {
  Object.defineProperty(SVGElement.prototype, 'getBBox', {
    configurable: true,
    value: () => new DOMRect(0, 0, 60, 20),
  })
  Object.defineProperty(SVGElement.prototype, 'getComputedTextLength', {
    configurable: true,
    value: () => 30,
  })
  const source = 'flowchart LR\n A[开始] --> B[结束]'
  for (const theme of ['light', 'dark'] as const) {
    const { svg } = await renderDiagram({ source, theme })
    expect(svg).toContain('开始')
    expect(svg).toContain('marker-end')
    expect(svg).not.toContain('foreignObject')
  }
}, 10000)
