import { expect, it, vi } from 'vitest'
import { testScope } from '@/test/scope'
import { getWorkspaceQueryClient } from '@/lib/workspace-query'
import type { SettingsView } from './api'
import {
  acceptSettings,
  readSettings,
  settingsOptions,
  markSettingsStale,
} from './settings-query'

const getSettings = vi.fn()
vi.mock('./api', () => ({ settingsApi: () => ({ getSettings }) }))
const view = (version: number) => ({ version }) as SettingsView
function setup() {
  const controller = new AbortController()
  const scope = { ...testScope, signal: controller.signal }
  const client = getWorkspaceQueryClient(scope)
  const state = () => client.getQueryState(settingsOptions(scope).queryKey)
  getSettings.mockReset()
  return { scope, controller, state }
}
it('accepts zero and same-version changes without renewing stale responses', async () => {
  const { scope, state } = setup()
  await acceptSettings(scope, view(0))
  expect(state()?.data?.version).toBe(0)
  await acceptSettings(scope, { ...view(0), models: [] })
  expect(state()?.data?.models).toEqual([])
  await acceptSettings(scope, view(2))
  const previous = state()
  getSettings.mockResolvedValue(view(1))
  await expect(readSettings(scope, 'force')).rejects.toThrow()
  expect(state()?.dataUpdatedAt).toBe(previous?.dataUpdatedAt)
  expect(state()?.data?.version).toBe(2)
})
it.each([true, false])(
  'shares reads and ignores late results after a write, failure=%s',
  async fail => {
    const { scope, state } = setup()
    const old = Promise.withResolvers<SettingsView>()
    getSettings.mockReturnValue(old.promise)
    const reads = Promise.allSettled([
      readSettings(scope, 'force'),
      readSettings(scope, 'force'),
    ])
    expect(getSettings).toHaveBeenCalledTimes(1)
    await acceptSettings(scope, view(2))
    if (fail) old.reject(Error('late'))
    else old.resolve(view(1))
    await reads
    expect(state()).toMatchObject({
      data: view(2),
      status: 'success',
      fetchStatus: 'idle',
    })
  },
)
it('reconciles with a new request and rejects retired scopes', async () => {
  const { scope, state, controller } = setup()
  getSettings
    .mockReturnValueOnce(new Promise(() => {}))
    .mockResolvedValue(view(3))
  const first = readSettings(scope, 'force').catch(() => null)
  expect(await readSettings(scope, 'reconcile')).toEqual(view(3))
  await first
  expect(getSettings).toHaveBeenCalledTimes(2)
  markSettingsStale(scope)
  expect(state()?.isInvalidated).toBe(true)
  controller.abort()
  await acceptSettings(scope, view(4))
  expect(state()).toBeUndefined()
})
