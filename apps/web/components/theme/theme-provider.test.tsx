import { render, screen } from '@testing-library/react'
import { useTheme } from 'next-themes'
import { afterEach, describe, expect, it } from 'vitest'

import { ThemeProvider } from './theme-provider'

function Probe() {
  const { theme, resolvedTheme } = useTheme()
  return <span data-testid="probe">{`${theme}|${resolvedTheme}`}</span>
}

afterEach(() => {
  localStorage.clear()
  document.documentElement.className = ''
  document.documentElement.removeAttribute('style')
})

describe('ThemeProvider', () => {
  it('resolves the system preference and applies it to <html>', async () => {
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )

    expect(await screen.findByText('system|light')).toBeInTheDocument()
    expect(document.documentElement).toHaveClass('light')
    expect(document.documentElement.style.colorScheme).toBe('light')
  })
})
