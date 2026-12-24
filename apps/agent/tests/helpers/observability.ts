import { Agent } from '@mastra/core/agent'
import { Mastra } from '@mastra/core/mastra'
import type { PostgresStoreVNext } from '@mastra/pg'
import { convertArrayToReadableStream } from 'ai/test'
import type { Observability } from '@mastra/observability'
import type { PostgresStorage } from '../../src/mastra/storage/postgres'
import {
  initStorageWithObservability,
  type StartCleanup,
} from '../../src/observability/lifecycle'
import { createBackendObservability } from '../../src/observability/exporter'

export async function createTestMastra(
  storage: PostgresStorage,
  timeoutMs?: number,
  startCleanup?: StartCleanup,
) {
  const lifecycle = await initStorageWithObservability(
    storage,
    timeoutMs,
    startCleanup,
  )
  const service = buildService(
    storage,
    createBackendObservability(lifecycle, 'pg-validation'),
  )
  return { ...service, isReady: lifecycle.isReady }
}

export function buildService<T extends Observability | undefined>(
  storage: PostgresStoreVNext,
  observability: T,
) {
  const finish = {
    finishReason: { unified: 'stop', raw: 'stop' },
    usage: {
      inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 1, text: 1, reasoning: 0 },
    },
  } as const
  const pgValidation = new Agent({
    id: 'pgValidation',
    name: 'PG Validation',
    instructions: 'Reply with pong.',
    model: {
      specificationVersion: 'v3',
      provider: 'local',
      modelId: 'pg-mock',
      supportedUrls: {},
      doGenerate: async () => ({
        ...finish,
        content: [{ type: 'text', text: 'pong' }],
        warnings: [],
      }),
      doStream: async () => ({
        stream: convertArrayToReadableStream([
          { type: 'text-start', id: '1' },
          { type: 'text-delta', id: '1', delta: 'pong' },
          { type: 'text-end', id: '1' },
          { type: 'finish', ...finish },
        ]),
      }),
    },
    inputProcessors: [
      {
        id: 'pg-validation-input',
        processInput({ messages, metrics, loggerVNext }) {
          metrics?.gauge('pg_validation.input_messages').set(messages.length)
          loggerVNext?.warn('pg_validation.received')
          return messages
        },
      },
    ],
  })
  const mastra = new Mastra({
    agents: { pgValidation },
    storage,
    ...(observability && { observability }),
  })
  return { mastra, observability }
}
