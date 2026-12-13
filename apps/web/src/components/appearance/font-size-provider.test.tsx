import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  FONT_SIZE_STORAGE_KEY,
  FontSizeProvider,
  useFontSize,
} from './font-size-provider'

function Probe() {
  const { fontSize, setFontSize } = useFontSize()
  return (
    <button type="button" onClick={() => setFontSize('small')}>
      {fontSize}
    </button>
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  delete document.documentElement.dataset.fontSize
})

describe('FontSizeProvider', () => {
  it('defaults to standard when no preference is stored', async () => {
    render(
      <FontSizeProvider>
        <Probe />
      </FontSizeProvider>,
    )

    expect(
      await screen.findByRole('button', { name: 'standard' }),
    ).toBeInTheDocument()
    expect(document.documentElement.dataset.fontSize).toBe('standard')
  })

  it('restores a stored preference', async () => {
    localStorage.setItem(FONT_SIZE_STORAGE_KEY, 'large')

    render(
      <FontSizeProvider>
        <Probe />
      </FontSizeProvider>,
    )

    expect(
      await screen.findByRole('button', { name: 'large' }),
    ).toBeInTheDocument()
    expect(document.documentElement.dataset.fontSize).toBe('large')
  })

  it('falls back to standard for an invalid preference', async () => {
    localStorage.setItem(FONT_SIZE_STORAGE_KEY, 'invalid')

    render(
      <FontSizeProvider>
        <Probe />
      </FontSizeProvider>,
    )

    expect(
      await screen.findByRole('button', { name: 'standard' }),
    ).toBeInTheDocument()
    expect(document.documentElement.dataset.fontSize).toBe('standard')
  })

  it('applies and persists a new preference immediately', async () => {
    const user = userEvent.setup()
    render(
      <FontSizeProvider>
        <Probe />
      </FontSizeProvider>,
    )

    await user.click(await screen.findByRole('button', { name: 'standard' }))

    expect(screen.getByRole('button', { name: 'small' })).toBeInTheDocument()
    expect(document.documentElement.dataset.fontSize).toBe('small')
    expect(localStorage.getItem(FONT_SIZE_STORAGE_KEY)).toBe('small')
  })

  it('still works when localStorage throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage unavailable')
    })

    render(
      <FontSizeProvider>
        <Probe />
      </FontSizeProvider>,
    )

    expect(
      await screen.findByRole('button', { name: 'standard' }),
    ).toBeInTheDocument()
    expect(document.documentElement.dataset.fontSize).toBe('standard')
  })
})
