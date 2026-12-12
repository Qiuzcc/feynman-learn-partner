import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  SETTINGS_ROUTE_STORAGE_KEY,
  getCachedSettingsRoute,
  rememberSettingsRoute,
} from './settings-route-storage'

afterEach(() => {
  vi.restoreAllMocks()
  window.sessionStorage.clear()
})

describe('settings route storage', () => {
  it('returns null when no route is cached', () => {
    expect(getCachedSettingsRoute()).toBeNull()
  })

  it.each([
    '/settings/models',
    '/settings/web-search',
    '/settings/conversation',
    '/settings/appearance',
  ])('returns the valid cached route %s', pathname => {
    window.sessionStorage.setItem(SETTINGS_ROUTE_STORAGE_KEY, pathname)

    expect(getCachedSettingsRoute()).toBe(pathname)
  })

  it('ignores an invalid cached route', () => {
    window.sessionStorage.setItem(SETTINGS_ROUTE_STORAGE_KEY, '/settings')

    expect(getCachedSettingsRoute()).toBeNull()
  })

  it('only writes valid routes', () => {
    rememberSettingsRoute('/settings/appearance')
    rememberSettingsRoute('/settings')

    expect(window.sessionStorage.getItem(SETTINGS_ROUTE_STORAGE_KEY)).toBe(
      '/settings/appearance',
    )
  })

  it('returns null when reading storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage unavailable')
    })

    expect(getCachedSettingsRoute()).toBeNull()
  })

  it('ignores write failures', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage unavailable')
    })

    expect(() => rememberSettingsRoute('/settings/models')).not.toThrow()
  })
})
