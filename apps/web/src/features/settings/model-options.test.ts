import { describe, expect, it } from 'vitest'
import {
  CONTEXT_LIMIT_TIERS,
  DEFAULT_CONTEXT_LIMIT,
  getAvailableContextLimits,
} from './model-options'

describe('getAvailableContextLimits', () => {
  it('only offers tiers within the model context window', () => {
    expect(getAvailableContextLimits(500_000)).toEqual([200_000, 400_000])
    expect(getAvailableContextLimits(1_024_000)).toEqual(CONTEXT_LIMIT_TIERS)
  })

  it('offers no tiers for windows smaller than 200K', () => {
    expect(getAvailableContextLimits(128_000)).toEqual([])
  })

  it('offers no tiers when the context window is unknown', () => {
    expect(getAvailableContextLimits(null)).toEqual([])
  })

  it('includes a tier that exactly matches the context window', () => {
    expect(getAvailableContextLimits(400_000)).toEqual([200_000, 400_000])
  })

  it('defaults to 200K', () => {
    expect(DEFAULT_CONTEXT_LIMIT).toBe(200_000)
  })
})
