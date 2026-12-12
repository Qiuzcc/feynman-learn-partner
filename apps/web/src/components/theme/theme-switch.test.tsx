import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import { ThemeProvider, THEME_STORAGE_KEY } from './theme-provider'
import { ThemeSwitch } from './theme-switch'

afterEach(() => {
  localStorage.clear()
  document.documentElement.className = ''
  document.documentElement.removeAttribute('style')
})

describe('ThemeSwitch', () => {
  it('starts on system and exposes the next theme action', async () => {
    render(
      <ThemeProvider>
        <ThemeSwitch />
      </ThemeProvider>,
    )

    const button = await screen.findByRole('button', {
      name: '切换到浅色主题',
    })
    expect(button).toHaveAccessibleName('切换到浅色主题')
    expect(button).toHaveAttribute('title', '切换到浅色主题')
  })

  it('cycles system → light → dark → system', async () => {
    const user = userEvent.setup()
    render(
      <ThemeProvider>
        <ThemeSwitch />
      </ThemeProvider>,
    )

    await user.click(
      await screen.findByRole('button', { name: '切换到浅色主题' }),
    )
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light')
    expect(
      await screen.findByRole('button', { name: '切换到深色主题' }),
    ).toHaveAccessibleName('切换到深色主题')

    await user.click(screen.getByRole('button', { name: '切换到深色主题' }))
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
    expect(
      await screen.findByRole('button', { name: '切换到跟随系统主题' }),
    ).toHaveAccessibleName('切换到跟随系统主题')

    await user.click(screen.getByRole('button', { name: '切换到跟随系统主题' }))
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('system')
    expect(
      await screen.findByRole('button', { name: '切换到浅色主题' }),
    ).toHaveAccessibleName('切换到浅色主题')
  })

  it('falls back to system without a provider', async () => {
    render(<ThemeSwitch />)

    const button = await screen.findByRole('button', {
      name: '切换到浅色主题',
    })
    expect(button).toHaveAttribute('title', '切换到浅色主题')
  })
})
