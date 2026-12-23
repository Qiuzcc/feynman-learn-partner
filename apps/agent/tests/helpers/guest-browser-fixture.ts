import { once } from 'node:events'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { startBackend } from '../../src/api/server'
import { readPublicServices } from '../../src/config/public-services'
import { prepareBackendDatabase, registerClient } from './backend'
import { startProviders } from './providers'
import { createGuestCleanup } from '../../src/services/guest/cleanup'
import { guestStorage } from '../../src/mastra/storage/guest-cleanup'
import { createUsage } from '../../src/services/guest/usage'

const [, , base, home] = process.argv
assert.ok(base && home && process.send)
for (const url of [base, home])
  assert.match(url, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/)
const pools = await prepareBackendDatabase()
const upstream = await startProviders()
const users = new Set<string>()
let calls = 0
const services = readPublicServices({
  BACKEND_PUBLIC_MODEL_PROVIDER: 'deepseek',
  BACKEND_PUBLIC_MODEL_ID: 'deepseek-flash',
  BACKEND_PUBLIC_MODEL_API_KEY: 'synthetic',
  BACKEND_PUBLIC_MODEL_USER_DAILY_CALLS: '30',
  BACKEND_PUBLIC_MODEL_GLOBAL_DAILY_CALLS: '2000000000',
  BACKEND_PUBLIC_SEARCH_PROVIDER: 'deepseek',
  BACKEND_PUBLIC_SEARCH_API_KEY: 'synthetic',
  BACKEND_PUBLIC_SPEECH_PROVIDER: 'bailian',
  BACKEND_PUBLIC_SPEECH_WORKSPACE_ID: 'demo-workspace',
  BACKEND_PUBLIC_SPEECH_API_KEY: 'synthetic',
  BACKEND_PUBLIC_SPEECH_USER_DAILY_SECONDS: '3',
})
const defaults = structuredClone(services.limits)
const opts: Parameters<typeof startBackend>[0] = {
  pools,
  baseURL: base,
  origins: [base, home],
  secret: randomBytes(32).toString('hex'),
  encryptionKey: randomBytes(32).toString('base64'),
  registrationOpen: true,
  observabilityEnabled: false,
  publicServices: services,
  runtimeFetch: async () => {
    throw Error('No personal requests expected')
  },
  publicFetchImpl: async (input, init) => {
    calls++
    const body = JSON.parse(String(init?.body))
    if (
      JSON.stringify(body).includes('transcript') &&
      !body.stream &&
      body.response_format
    ) {
      const content = JSON.stringify({
        summary: '模拟评估通过',
        changes: '',
        followUpQuestions: ['为什么？'],
        knowledgePoints: [
          { id: 'p', name: '散射', status: 'partial', reason: '可继续说明' },
        ],
      })
      return Response.json({
        id: 'reply',
        created: 1,
        model: 'mock-model',
        choices: [
          {
            index: 0,
            finish_reason: 'stop',
            message: { role: 'assistant', content },
          },
        ],
      })
    }
    const url = new URL(input instanceof Request ? input.url : String(input))
    return fetch(
      upstream.url +
        (url.pathname.endsWith('/chat/completions')
          ? '/chat/completions'
          : '/tools/search'),
      init,
    )
  },
  openSpeech(_, emit) {
    let heard = false
    queueMicrotask(() => emit({ type: 'ready' }))
    return {
      send(frame) {
        if (!heard && new Uint8Array(frame).some(n => n !== 0)) {
          heard = true
          emit({ type: 'partial', text: '正在讲解' })
        }
      },
      abort() {},
      async finish() {
        if (heard) emit({ type: 'final', key: 'last', text: '确认的最后一句' })
        emit({ type: 'done' })
      },
    }
  },
}
let server: Awaited<ReturnType<typeof startBackend>> | undefined
let account: string | undefined
try {
  server = await startBackend(opts)
  const { email, password, userId } = await registerClient(base)
  account = userId
  process.on(
    'message',
    async ({ action, id }: { action: string; id?: string }) => {
      if (action === 'remember' && id) users.add(id)
      if (action === 'search') services.limits.search.user = 0
      if (action === 'model') services.limits.model.user = 0
      if (action === 'global') services.limits.model.global = 0
      if (action === 'reset')
        Object.assign(services.limits, structuredClone(defaults))
      if (action === 'restart') {
        await server!.close()
        server = await startBackend({
          ...opts,
          publicServices: readPublicServices({}),
        })
      }
      if (process.connected) process.send?.({ calls })
    },
  )
  process.send({ email, password })
  await once(process, 'disconnect')
} finally {
  await server?.close()
  await upstream.close()
  try {
    if (account)
      await pools.appPool.query('delete from auth."user" where id=$1', [
        account,
      ])
    if (users.size) {
      await pools.appPool.query(
        "update app.guest_workspaces set status='retired' where user_id=any($1)",
        [[...users]],
      )
      const cleanup = createGuestCleanup(
        pools.db,
        guestStorage,
        createUsage(pools.db, services),
      )
      await cleanup.runOnce()
      await cleanup.stop()
      assert.equal(
        (
          await pools.appPool.query(
            'select 1 from auth."user" where is_anonymous and id=any($1)',
            [[...users]],
          )
        ).rowCount,
        0,
      )
    }
  } finally {
    await pools.close()
  }
}
