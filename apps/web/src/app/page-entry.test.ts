import { expect, it, vi } from 'vitest'

const initialize = vi.hoisted(() => vi.fn())
vi.mock('dompurify', () => {
  initialize()
  return { default: {} }
})

it('collects loaders for the guest entry without evaluating the SVG sanitizer', async () => {
  const { getIdleLoaders } = await import('./page-loaders')
  getIdleLoaders()
  expect(initialize).not.toHaveBeenCalled()
})
