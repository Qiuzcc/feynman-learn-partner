import { render, screen } from '@testing-library/react'
import { it, expect } from 'vitest'
import { WebFetch } from './web-fetch.aui'
it('shows the page link only when the read succeeds', () => {
  const source = { url: 'https://a.test', title: 'Guide', host: 'a.test' }
  const { rerender, container } = render(<WebFetch status="running" />)
  expect(container.textContent).toBeTruthy()
  rerender(<WebFetch status="error" host={source.host} />)
  const error = container.textContent
  rerender(<WebFetch status="cancelled" host={source.host} />)
  expect(container.textContent).not.toBe(error)
  expect(screen.queryByRole('link')).toBeNull()
  rerender(<WebFetch status="complete" source={source} />)
  expect(screen.getByRole('link')).toHaveAttribute('href', source.url)
})
