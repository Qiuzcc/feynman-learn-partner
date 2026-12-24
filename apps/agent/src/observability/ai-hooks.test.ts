import { afterEach, expect, it, vi } from 'vitest'
import { register } from 'node:module'
vi.mock('node:module', { spy: true })
afterEach(() => {
  vi.restoreAllMocks()
  vi.resetModules()
  vi.clearAllMocks()
})

it.each([true, false])(
  'registers once and remembers ESM hook availability (%s)',
  async available => {
    const load = vi.mocked(register).mockImplementation(() => {
      if (!available) throw Error('PRIVATE_TEST_SENTINEL')
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { registerAiHooks } = await import('./ai-hooks')
    expect(registerAiHooks()).toBe(available)
    expect(registerAiHooks()).toBe(available)
    expect(load).toHaveBeenCalledExactlyOnceWith(
      '@loongsuite/cms_node_sdk/import-hooks',
      expect.any(String),
      {
        data: {
          include: [
            'ai',
            '@mastra/core',
            '@mastra/core/mastra',
            'pino',
            'winston',
            'bunyan',
          ],
        },
      },
    )
    expect(warn).toHaveBeenCalledTimes(available ? 0 : 1)
    expect(JSON.stringify(warn.mock.calls)).not.toContain(
      'PRIVATE_TEST_SENTINEL',
    )
  },
)
