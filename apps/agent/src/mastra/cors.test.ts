import { describe, expect, it } from 'vitest'

import { resolveCorsOrigins } from './cors'

const WEB_DEV_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000']

describe('resolveCorsOrigins', () => {
  it('falls back to the web dev origins', () => {
    expect(resolveCorsOrigins(undefined)).toEqual(WEB_DEV_ORIGINS)
  })

  it('splits and trims a comma separated list', () => {
    expect(
      resolveCorsOrigins(' app://mastra-shell , http://localhost:3000 '),
    ).toEqual(['app://mastra-shell', 'http://localhost:3000'])
  })

  it('treats blank values as unset', () => {
    expect(resolveCorsOrigins('  ,  ')).toEqual(WEB_DEV_ORIGINS)
  })
})
