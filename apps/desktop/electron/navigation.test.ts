import { describe, expect, it } from 'vitest'

import { decideNavigation } from './navigation'

const origins = ['app://mastra-shell', 'http://localhost:3000']

describe('decideNavigation', () => {
  it('allows the shell origin', () => {
    expect(decideNavigation('app://mastra-shell/index.html', origins)).toBe(
      'allow',
    )
  })

  it('allows the dev renderer origin', () => {
    expect(decideNavigation('http://localhost:3000/', origins)).toBe('allow')
  })

  it('sends web links to the system browser', () => {
    expect(decideNavigation('https://example.com/post', origins)).toBe(
      'external',
    )
  })

  it('blocks other schemes', () => {
    expect(decideNavigation('javascript:alert(1)', origins)).toBe('block')
    expect(decideNavigation('file:///etc/passwd', origins)).toBe('block')
    expect(decideNavigation('app://other-host/index.html', origins)).toBe(
      'block',
    )
  })

  it('blocks malformed urls', () => {
    expect(decideNavigation('not a url', origins)).toBe('block')
  })
})
