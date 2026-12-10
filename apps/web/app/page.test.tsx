import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import Home from './page'

vi.mock('@/components/app/app-shell', () => ({
  AppShell: () => <div>App shell</div>,
}))

describe('chat page', () => {
  it('mounts the app shell', async () => {
    render(<Home />)

    expect(await screen.findByText('App shell')).toBeInTheDocument()
  })
})
