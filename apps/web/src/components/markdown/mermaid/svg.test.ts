import { it, expect } from 'vitest'
import { validateSvg } from './svg'
const diagram = (body: string) =>
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 80">' +
  body +
  '</svg>'
it.each([
  '<script/>',
  '<foreignObject/>',
  '<g onload="bad"/>',
  '<use href="https://example.org"/>',
  '<style>@import "bad"</style>',
  '<rect style="fill:url(https://example.org)"/>',
  '<animate/>',
])('rejects active content %s', body =>
  expect(validateSvg(diagram(body))).toBeNull(),
)
it('keeps Chinese, styles and local arrows across a second validation', () => {
  const result = validateSvg(
    diagram(
      '<style>.node {fill:#abc}</style><marker id="a"/><path marker-end="url(#a)"/><text>你好</text>',
    ),
  )
  expect(result?.svg).toContain('你好')
  expect(result?.svg).toContain('url(#a)')
  expect(result?.svg).toContain('fill:')
  expect(result?.svg).toContain('viewBox=')
  expect(validateSvg(result!.svg)).toEqual(result)
  expect(validateSvg('<svg/>')).toBeNull()
})
