import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { App } from './app'

vi.mock('@/components/app/app-shell', () => ({
  AppShell: () => <div>App shell</div>,
}))

describe('app root', () => {
  it('mounts the app shell', async () => {
    render(<App />)

    expect(await screen.findByText('App shell')).toBeInTheDocument()
  })
})
