import { expect, it, vi } from 'vitest'
import { preloadMermaid } from './load-mermaid'
const engine = vi.hoisted(() => ({ initialize: vi.fn(), render: vi.fn() }))
const imported = vi.hoisted(() => vi.fn())
vi.mock('mermaid', () => {
  imported()
  return { default: engine }
})
it('imports the public module without initializing or drawing', async () => {
  expect(imported).not.toHaveBeenCalled()
  await preloadMermaid()
  expect(imported).toHaveBeenCalledOnce()
  expect(engine.initialize).not.toHaveBeenCalled()
  expect(engine.render).not.toHaveBeenCalled()
})
