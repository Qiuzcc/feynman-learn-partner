import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'

import { ThreadWelcome } from './thread.aui'

it('renders the default greeting without the learning flow', () => {
  render(<ThreadWelcome />)
  expect(screen.queryByRole('list')).toBeNull()
  expect(screen.getByText('今天有什么可以帮你？')).toBeInTheDocument()
})
