import { afterEach, describe, expect, it, vi } from 'vitest'

import { workspaceLayoutStorage } from './workspace-layout-storage'

afterEach(() => {
  vi.unstubAllGlobals()
  window.localStorage.clear()
  window.sessionStorage.clear()
})

describe('workspaceLayoutStorage', () => {
  it('reads and writes through sessionStorage', () => {
    workspaceLayoutStorage.setItem('probe', '1')

    expect(window.sessionStorage.getItem('probe')).toBe('1')
    expect(workspaceLayoutStorage.getItem('probe')).toBe('1')
  })

  it('does not touch localStorage', () => {
    workspaceLayoutStorage.setItem('probe', '1')

    expect(window.localStorage.getItem('probe')).toBeNull()
  })

  it('returns null for a missing key', () => {
    expect(workspaceLayoutStorage.getItem('missing')).toBeNull()
  })

  it('does not touch storage without a window (server render)', () => {
    vi.stubGlobal('window', undefined)

    expect(() => workspaceLayoutStorage.setItem('probe', '1')).not.toThrow()
    expect(workspaceLayoutStorage.getItem('probe')).toBeNull()
  })

  it('returns null when reading storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage unavailable')
    })

    expect(workspaceLayoutStorage.getItem('probe')).toBeNull()
  })

  it('ignores write failures', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage unavailable')
    })

    expect(() => workspaceLayoutStorage.setItem('probe', '1')).not.toThrow()
  })
})
