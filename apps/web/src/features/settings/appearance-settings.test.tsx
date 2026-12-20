import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import {
  FONT_SIZE_STORAGE_KEY,
  FontSizeProvider,
} from '@/components/appearance/font-size-provider'

import { AppearanceSettings } from './appearance-settings'

afterEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.fontSize
})

describe('AppearanceSettings', () => {
  it('defaults to the standard option', () => {
    render(
      <FontSizeProvider>
        <AppearanceSettings />
      </FontSizeProvider>,
    )

    const group = screen.getByRole('group', { name: '字号' })
    const heading = screen.getByRole('heading', { level: 2 })
    expect(group).toHaveAccessibleName(heading.textContent!)
    expect(within(group).getAllByRole('radio')).toHaveLength(3)
    expect(screen.getByRole('radio', { name: '小' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: '标准' })).toBeChecked()
    expect(screen.getByRole('radio', { name: '大' })).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: '保存设置' }),
    ).not.toBeInTheDocument()
  })

  it('applies and persists the selected size immediately', async () => {
    const user = userEvent.setup()
    render(
      <FontSizeProvider>
        <AppearanceSettings />
      </FontSizeProvider>,
    )

    await user.click(screen.getByRole('radio', { name: '大' }))

    expect(screen.getByRole('radio', { name: '大' })).toBeChecked()
    expect(document.documentElement.dataset.fontSize).toBe('large')
    expect(localStorage.getItem(FONT_SIZE_STORAGE_KEY)).toBe('large')
    expect(screen.getByRole('status')).toBeInTheDocument()
  })
})
