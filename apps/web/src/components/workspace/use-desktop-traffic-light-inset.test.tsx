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

const originalInnerWidth = window.innerWidth
const originalScreenWidth = window.screen.width

function setViewport(innerWidth: number, screenWidth: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: innerWidth,
  })
  Object.defineProperty(window.screen, 'width', {
    configurable: true,
    value: screenWidth,
  })
}

beforeEach(() => {
  config.IS_DESKTOP = true
  setViewport(600, 1200)
})

afterEach(() => {
  setViewport(originalInnerWidth, originalScreenWidth)
})

describe('useDesktopWindowed', () => {
  it('returns false outside desktop builds', () => {
    config.IS_DESKTOP = false

    const { result } = renderHook(() => useDesktopWindowed())

    expect(result.current).toBe(false)
  })

  it('returns true in a half-screen desktop window', () => {
    const { result } = renderHook(() => useDesktopWindowed())

    expect(result.current).toBe(true)
  })

  it('returns false in fullscreen and updates after resize', () => {
    const { result } = renderHook(() => useDesktopWindowed())
    expect(result.current).toBe(true)

    act(() => {
      setViewport(1200, 1200)
      window.dispatchEvent(new Event('resize'))
    })
    expect(result.current).toBe(false)

    act(() => {
      setViewport(600, 1200)
      window.dispatchEvent(new Event('resize'))
    })
    expect(result.current).toBe(true)
  })
})

describe('useDesktopTrafficLightInset', () => {
  it('returns false outside desktop builds', () => {
    config.IS_DESKTOP = false

    const { result } = renderHook(() => useDesktopTrafficLightInset(true))

    expect(result.current).toBe(false)
  })

  it('returns false in fullscreen', () => {
    setViewport(1200, 1200)

    const { result } = renderHook(() => useDesktopTrafficLightInset(true))

    expect(result.current).toBe(false)
  })

  it('returns false when the sidebar is expanded', () => {
    const { result } = renderHook(() => useDesktopTrafficLightInset(false))

    expect(result.current).toBe(false)
  })

  it('returns true in a half-screen desktop window with the sidebar collapsed', () => {
    const { result } = renderHook(() => useDesktopTrafficLightInset(true))

    expect(result.current).toBe(true)
  })

  it('updates when the window crosses the fullscreen boundary', () => {
    const { result } = renderHook(() => useDesktopTrafficLightInset(true))
    expect(result.current).toBe(true)

    act(() => {
      setViewport(1200, 1200)
      window.dispatchEvent(new Event('resize'))
    })
    expect(result.current).toBe(false)

    act(() => {
      setViewport(600, 1200)
      window.dispatchEvent(new Event('resize'))
    })
    expect(result.current).toBe(true)
  })
})
