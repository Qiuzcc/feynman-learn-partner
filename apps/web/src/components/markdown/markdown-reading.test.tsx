import { expect, it } from 'vitest'
import { matchesTitle } from './markdown-reading'

it('compares normalized visible text only for heading nodes', () => {
  const heading = document.createElement('h2')
  const strong = document.createElement('strong')
  strong.textContent = ' B'
  heading.append('  A \n', strong)
  expect(matchesTitle(heading, ' A B  ')).toBe(true)
  expect(matchesTitle(heading, 'Other')).toBe(false)
  const p = document.createElement('p')
  p.textContent = 'A B'
  expect(matchesTitle(p, 'A B')).toBe(false)
  expect(matchesTitle(null, '')).toBe(false)
})
