import { beforeAll, it, expect } from 'vitest'
import { renderDiagram } from './engine'
beforeAll(() => {
  Object.defineProperty(SVGElement.prototype, 'getBBox', {
    configurable: true,
    value: () => new DOMRect(0, 0, 60, 20),
  })
})
it('renders a real diagram for each theme with Chinese labels and arrows', async () => {
  const source = 'flowchart LR\n A[开始] --> B[结束]'
  for (const theme of ['light', 'dark'] as const) {
    const { svg } = await renderDiagram({ source, theme })
    expect(svg).toContain('开始')
    expect(svg).toContain('marker-end')
    expect(svg).not.toContain('foreignObject')
  }
}, 10000)

it.each([
  'sequenceDiagram\nAlice->>Bob: 学习',
  'stateDiagram-v2\n[*] --> 学习',
  'classDiagram\nAnimal <|-- Duck',
  'pie title 测试\n "A": 20\n "B": 30',
  'flowchart TD\nA[第一步] -->|标签| B[第二步]',
])('preserves diagram content for %s', async source => {
  const result = await renderDiagram({ source, theme: 'light' })
  expect(result.svg).toContain('<text')
})
