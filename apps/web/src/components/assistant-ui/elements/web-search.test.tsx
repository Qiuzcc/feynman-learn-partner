import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { WebSearch } from './web-search.aui'

const results = ['a', 'b', 'c', 'd'].map(title => ({
  title,
  url: 'https://test.org/' + title,
  host: 'test.org',
}))
it.each([0, 1, 2, 4])('previews the first results of %i', n => {
  render(
    <WebSearch
      status="complete"
      query="sample"
      results={results.slice(0, n)}
    />,
  )
  expect(
    screen.queryAllByRole('link').map(x => x.getAttribute('href')),
  ).toEqual(results.slice(0, Math.min(n, 2)).map(x => x.url))
  expect(screen.queryAllByRole('button')).toHaveLength(n > 2 ? 1 : 0)
})
it('expands each result list independently', () => {
  render(
    <>
      <WebSearch status="complete" results={results} />
      <WebSearch status="complete" results={results} />
    </>,
  )
  const [a, b] = screen.getAllByRole('button')
  fireEvent.click(a)
  expect(screen.getAllByRole('link')).toHaveLength(6)
  expect(b).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(a)
  expect(screen.getAllByRole('link')).toHaveLength(4)
})
it('shows progress without a query and distinguishes failure and interruption', () => {
  const { rerender, container } = render(<WebSearch status="running" />)
  expect(container.textContent).toBeTruthy()
  rerender(<WebSearch status="error" />)
  const error = container.textContent
  rerender(<WebSearch status="cancelled" />)
  expect(container.textContent).not.toBe(error)
})
