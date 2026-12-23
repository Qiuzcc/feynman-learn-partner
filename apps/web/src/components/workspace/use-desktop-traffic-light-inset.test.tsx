import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  useDesktopTrafficLightInset,
  useDesktopWindowed,
} from './use-desktop-traffic-light-inset'

const config = vi.hoisted(() => ({ IS_DESKTOP: true }))

vi.mock('@/lib/config', () => ({
  get IS_DESKTOP() {
    return config.IS_DESKTOP
  },
}))

beforeEach(() => {
  config.IS_DESKTOP = true
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.documentElement.removeAttribute('data-desktop-fullscreen')
})

describe('useDesktopWindowed', () => {
  it('does not reserve window controls in a browser', () => {
    config.IS_DESKTOP = false
    const { result } = renderHook(() => useDesktopWindowed())
    expect(result.current).toBe(false)
  })

  it.each([960, 1728, 1920])(
    'reserves the controls at window width %i even when matching or exceeding screen width',
    width => {
      vi.stubGlobal('screen', { width: 1728 })
      vi.stubGlobal('innerWidth', width)
      const { result } = renderHook(() => useDesktopWindowed())
      expect(result.current).toBe(true)
    },
  )

  it('uses the initial native fullscreen state on reload', () => {
    document.documentElement.setAttribute('data-desktop-fullscreen', '')
    const { result } = renderHook(() => useDesktopWindowed())
    expect(result.current).toBe(false)
  })
})

describe('useDesktopTrafficLightInset', () => {
  it('keeps a collapsed browser sidebar free of desktop insets', () => {
    config.IS_DESKTOP = false
    const { result } = renderHook(() => useDesktopTrafficLightInset(true))
    expect(result.current).toBe(false)
  })

  it('tracks native fullscreen transitions without requiring a width change', async () => {
    const { result, rerender } = renderHook(
      collapsed => useDesktopTrafficLightInset(collapsed),
      { initialProps: false },
    )
    expect(result.current).toBe(false)
    rerender(true)
    expect(result.current).toBe(true)
    await act(async () => {
      document.documentElement.setAttribute('data-desktop-fullscreen', '')
    })
    expect(result.current).toBe(false)
    await act(async () => {
      document.documentElement.removeAttribute('data-desktop-fullscreen')
    })
    expect(result.current).toBe(true)
  })
})
