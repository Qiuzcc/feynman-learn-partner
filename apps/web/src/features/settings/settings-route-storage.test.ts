import { testScope } from '@/test/scope'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  getCachedSettingsRoute,
  rememberSettingsRoute,
} from './settings-route-storage'

afterEach(() => {
  vi.restoreAllMocks()
  window.sessionStorage.clear()
})

describe('settings route storage', () => {
  it('returns null when no route is cached', () => {
    expect(getCachedSettingsRoute(testScope)).toBeNull()
  })

  it.each([
    '/settings/ai-services',
    '/settings/models',
    '/settings/web-search',
    '/settings/conversation',
    '/settings/workflow',
    '/settings/appearance',
  ])('returns the valid cached route %s', pathname => {
    window.sessionStorage.setItem(
      JSON.stringify([location.origin, 'test', 'settings']),
      pathname,
    )

    expect(getCachedSettingsRoute(testScope)).toBe(pathname)
  })

  it('ignores an invalid cached route', () => {
    window.sessionStorage.setItem(
      JSON.stringify([location.origin, 'test', 'settings']),
      '/settings',
    )

    expect(getCachedSettingsRoute(testScope)).toBeNull()
  })

  it('only writes valid routes', () => {
    rememberSettingsRoute(testScope, '/settings/appearance')
    rememberSettingsRoute(testScope, '/settings')

    expect(
      window.sessionStorage.getItem(
        JSON.stringify([location.origin, 'test', 'settings']),
      ),
    ).toBe('/settings/appearance')
  })

  it('returns null when reading storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage unavailable')
    })

    expect(getCachedSettingsRoute(testScope)).toBeNull()
  })

  it('ignores write failures', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage unavailable')
    })

    expect(() =>
      rememberSettingsRoute(testScope, '/settings/models'),
    ).not.toThrow()
  })
})
