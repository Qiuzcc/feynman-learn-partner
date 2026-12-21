import { expect, it } from 'vitest'
import {
  parsePage,
  parseResults,
  readHost,
  readQuery,
  toolKind,
  toolState,
} from './web-tool'

it('recognizes only the registered names and tool ids', () => {
  expect(
    [
      'webSearchTool',
      'web-search',
      'webFetchTool',
      'web-fetch',
      'web-search-other',
    ].map(toolKind),
  ).toEqual(['search', 'search', 'fetch', 'fetch', 'other'])
})
it('distinguishes partial arguments, empty results and invalid output', () => {
  expect(readHost({})).toBeUndefined()
  expect(readQuery({ query: 42 })).toBeUndefined()
  expect(parseResults({ results: [] })).toEqual([])
  expect(parseResults(undefined)).toBeNull()
  expect(parseResults({ results: [{ url: 'javascript:alert(0)' }] })).toBeNull()
  expect(parsePage({ url: 'data:text/html,x' }, {})).toBeNull()
  const url = 'https://docs.test/page'
  expect(
    parseResults({ results: [null, { url, siteIcon: 'http://docs.test/i' }] }),
  ).toEqual([{ url, host: 'docs.test', title: 'docs.test' }])
  expect(parsePage({ url }, { content: 'private' })).toEqual({
    url,
    host: 'docs.test',
    title: 'docs.test',
  })
})
it('separates pending actions, interim results, errors and cancellation', () => {
  expect(
    toolState({
      status: { type: 'requires-action', reason: 'interrupt' },
      isPreliminary: true,
    }),
  ).toBe('action')
  expect(toolState({ status: { type: 'complete' }, isPreliminary: true })).toBe(
    'running',
  )
  expect(toolState({ status: { type: 'complete' }, isError: true })).toBe(
    'failed',
  )
  expect(
    toolState({
      status: { type: 'incomplete', reason: 'cancelled' },
      isPreliminary: true,
    }),
  ).toBe('cancelled')
})
