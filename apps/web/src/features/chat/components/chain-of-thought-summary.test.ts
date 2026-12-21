import { expect, it } from 'vitest'
import { summarizeProcess, formatSummary } from './chain-of-thought-summary'
import type { ToolState } from './web-tool'

const think = (startedAt: number, completedAt?: number) => ({
  type: 'reasoning' as const,
  text: 'x',
  timing: { startedAt, completedAt },
})
const call = (
  toolCallId: string,
  toolName: string,
  state: ToolState = 'success',
) => ({
  type: 'tool-call' as const,
  toolName,
  toolCallId,
  state,
  args: { query: toolCallId, url: 'https://a.test' },
  result: {
    title: 'a',
    results: ['a', 'a', 'b', 'c', 'd'].map(h => ({
      url: 'https://' + h + '.test',
    })),
  },
})
it('unions timed thoughts and omits unreliable durations', () => {
  expect(
    summarizeProcess([think(0, 2000), think(1000, 3000), think(8000, 10000)])
      .reasoningSeconds,
  ).toBe(5)
  expect(
    summarizeProcess([think(0, 2000), think(8000)]).reasoningSeconds,
  ).toBeUndefined()
})
it('counts successful calls, not pages or interim snapshots', () => {
  const s = summarizeProcess([
    call('a', 'web-search', 'running'),
    call('a', 'web-search'),
    { ...call('b', 'web-search'), result: { results: [] } },
    call('c', 'web-fetch'),
    call('d', 'web-fetch'),
    call('e', 'notes'),
    call('f', 'notes'),
    think(0, 5000),
  ])
  expect(s).toMatchObject({
    searchCount: 2,
    fetchCount: 2,
    otherToolCount: 2,
    failedCount: 0,
  })
  expect(s.sources.map(x => x.host)).toEqual(['a.test', 'b.test', 'c.test'])
  expect(formatSummary(s).match(/\d+/g)).toEqual(['5', '2', '2', '2'])
})
it('preserves earlier failures and selects the last running action', () => {
  const s = summarizeProcess([
    call('a', 'web-fetch', 'failed'),
    call('b', 'notes', 'cancelled'),
    call('c', 'web-fetch'),
    call('first', 'web-search', 'running'),
    call('last', 'web-search', 'running'),
  ])
  expect(s).toMatchObject({
    failedCount: 1,
    cancelledCount: 1,
    fetchCount: 1,
    searchCount: 0,
  })
  expect(formatSummary(s)).toContain('last')
})
