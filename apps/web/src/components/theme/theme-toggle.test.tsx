import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import { ThemeProvider } from './theme-provider'
import { ThemeToggle } from './theme-toggle'

afterEach(() => {
  localStorage.clear()
  document.documentElement.className = ''
  document.documentElement.removeAttribute('style')
})

describe('ThemeToggle', () => {
  it('cycles system → light → dark → system and persists the choice', async () => {
    const user = userEvent.setup()
    render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    )

    await user.click(
      await screen.findByRole('button', { name: 'Switch to light theme' }),
    )
    expect(localStorage.getItem('mastra-demo.theme')).toBe('light')

    await user.click(
      await screen.findByRole('button', { name: 'Switch to dark theme' }),
    )
    expect(localStorage.getItem('mastra-demo.theme')).toBe('dark')

    await user.click(
      await screen.findByRole('button', { name: 'Switch to system theme' }),
    )
    expect(localStorage.getItem('mastra-demo.theme')).toBe('system')
    expect(
      await screen.findByRole('button', { name: 'Switch to light theme' }),
    ).toBeInTheDocument()
  })
})
