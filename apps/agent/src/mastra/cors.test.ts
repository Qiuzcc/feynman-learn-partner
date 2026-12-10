import { describe, expect, it } from 'vitest'

import { resolveCorsOrigins } from './cors'

describe('resolveCorsOrigins', () => {
  it('falls back to the web dev origin', () => {
    expect(resolveCorsOrigins(undefined)).toEqual(['http://localhost:3000'])
  })

  it('splits and trims a comma separated list', () => {
    expect(
      resolveCorsOrigins(' app://mastra-shell , http://localhost:3000 '),
    ).toEqual(['app://mastra-shell', 'http://localhost:3000'])
  })

  it('treats blank values as unset', () => {
    expect(resolveCorsOrigins('  ,  ')).toEqual(['http://localhost:3000'])
  })
})
