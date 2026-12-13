import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Mastra } from '@mastra/core'
import { SpanType } from '@mastra/core/observability'
import { LibSQLStore } from '@mastra/libsql'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createObservability } from './observability'

let directory: string
let storage: LibSQLStore
let observability: ReturnType<typeof createObservability>

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'observability-e2e-'))
  storage = new LibSQLStore({
    id: 'observability-e2e-storage',
    url: `file:${join(directory, 'mastra.db')}`,
  })
  await storage.init()
  observability = createObservability()
  new Mastra({ storage, observability })
})

afterEach(async () => {
  await observability.shutdown()
  await storage.close()
  await rm(directory, { recursive: true, force: true })
})

describe('observability export pipeline', () => {
  it('samples, redacts, and persists a real span through the configured exporter', async () => {
    const instance = observability.getDefaultInstance()
    if (!instance) throw new Error('Expected default observability instance')
    const span = instance.startSpan({
      type: SpanType.GENERIC,
      name: 'redaction-check',
      input: {
        password: 'password-value',
        accessToken: 'access-token-value',
        refreshToken: 'refresh-token-value',
        webSearchApiKey: 'web-search-key-value',
        'x-api-key': 'x-api-key-value',
        nested: { apiKey: 'nested-key-value' },
        safe: 'visible-value',
      },
      metadata: {
        authorization: 'authorization-value',
        providerApiKey: 'provider-key-value',
      },
    })

    span.end({
      output: {
        refreshToken: 'output-refresh-token-value',
        result: 'done',
      },
    })
    await instance.flush()

    const store = await storage.getStore('observability')
    if (!store) throw new Error('Expected observability storage')
    const trace = await store.getTrace({ traceId: span.traceId })
    const stored = trace?.spans.find(item => item.spanId === span.id)

    expect(stored?.input).toEqual({
      password: '[REDACTED]',
      accessToken: '[REDACTED]',
      refreshToken: '[REDACTED]',
      webSearchApiKey: '[REDACTED]',
      'x-api-key': '[REDACTED]',
      nested: { apiKey: '[REDACTED]' },
      safe: 'visible-value',
    })
    expect(stored?.metadata).toMatchObject({
      authorization: '[REDACTED]',
      providerApiKey: '[REDACTED]',
    })
    expect(stored?.output).toEqual({
      refreshToken: '[REDACTED]',
      result: 'done',
    })
  })
})
