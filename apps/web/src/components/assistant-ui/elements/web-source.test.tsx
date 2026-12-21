import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { WebSourceLink, SourceIcons } from './web-source.aui'

const source = {
  url: 'https://a.test/',
  host: 'a.test',
  title: 'Docs',
  icon: 'https://a.test/icon',
}
it('isolates the external page and substitutes a broken icon', () => {
  const { container } = render(<WebSourceLink source={source} />)
  const link = screen.getByRole('link')
  expect(link).toHaveAttribute('href', source.url)
  expect(link.getAttribute('rel')).toContain('noopener')
  fireEvent.error(container.querySelector('img')!)
  expect(container.querySelector('img')).toBeNull()
  expect(link).toHaveTextContent(source.title)
})
it('keeps the provided icon order', () => {
  const icons = [
    source,
    { ...source, host: 'b.test', icon: 'https://b.test/i' },
  ]
  const { container } = render(<SourceIcons sources={icons} />)
  expect(Array.from(container.querySelectorAll('img'), img => img.src)).toEqual(
    icons.map(s => s.icon),
  )
})
