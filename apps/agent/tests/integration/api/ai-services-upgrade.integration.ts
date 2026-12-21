import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { databaseEnv, testContainer } from '../../helpers/postgres'
import { createDatabasePools, type BackendPools } from '../../../src/db/pools'
import { user } from '../../../src/db/schema'
import { createCredentials } from '../../../src/services/settings/credentials'
import { SettingsStore } from '../../../src/services/settings/settings'
import { verifyStoredCredentials } from '../../../src/services/settings/verify-credentials'

const migrations = new URL('../../../drizzle/', import.meta.url)
async function migrate(
  { appPool }: BackendPools,
  from: number,
  through: number,
) {
  for (const path of readdirSync(migrations)
    .filter(p => p.endsWith('.sql'))
    .sort()) {
    const n = Number(path.slice(0, 4))
    if (n >= from && n <= through)
      await appPool.query(readFileSync(new URL(path, migrations), 'utf8'))
  }
}

const userId = 'owner'
const ref = { modelEntryId: 'old', connectionId: 'conn' }
const credentials = createCredentials(randomBytes(32).toString('base64'))
async function seed({ appPool, db }: BackendPools) {
  await db.insert(user).values({
    id: userId,
    name: 'test',
    email: 'owner@test.invalid',
    emailVerified: true,
  })
  const model = credentials.seal(
    { userId, purpose: 'model', id: 'conn' },
    'old-model',
  )
  const speech = credentials.seal(
    { userId, purpose: 'speech', id: 'bailian' },
    'old-speech',
  )
  const search = credentials.seal(
    { userId, purpose: 'search', id: userId },
    'old-search',
  )
  await appPool.query(
    `insert into app.model_connections(id,user_id,provider_id,provider_name,base_url,encrypted_api_key,nonce)
  values('conn','owner','deepseek','DeepSeek','https://api.deepseek.com',$1,$2)`,
    [model, JSON.parse(model).nonce],
  )
  await appPool.query(`insert into app.model_entries(id,user_id,connection_id,provider_id,provider_name,base_url,model_id,reasoning_levels,status)
  values('old','owner','conn','deepseek','DeepSeek','https://api.deepseek.com','deepseek-v4-pro','["high"]','connected')`)
  await appPool.query(
    `insert into app.speech_settings(user_id,provider,workspace_id,encrypted_api_key) values('owner','bailian','test',$1)`,
    [speech],
  )
  const stage = { modelEntryId: 'old', reasoningLevel: 'high' }
  await appPool.query(
    `insert into app.user_settings(user_id,default_model_entry_id,default_reasoning_level,workflow_models,web_search_encrypted_api_key,web_search_nonce,web_search_status,active_speech_provider,version)
  values('owner','old','high',$1,$2,$3,'connected','bailian',5)`,
    [
      { mode: 'custom', outline: stage, document: stage },
      search,
      JSON.parse(search).nonce,
    ],
  )
  await appPool.query(
    'create schema mastra; create table mastra.mastra_threads (id text primary key, "resourceId" text, metadata jsonb)',
  )
  await appPool.query(
    `insert into mastra.mastra_threads values ('thread','owner',$1)`,
    [{ runtimeConfig: { ...ref, reasoningLevel: 'high' } }],
  )
}
async function bindings({ appPool }: BackendPools) {
  return (
    await appPool.query(`select c.id, c.encrypted_api_key, m.model_id, m.reasoning_levels, s.workflow_models,
  s.default_model_entry_id,s.default_reasoning_level,s.active_speech_provider,s.web_search_encrypted_api_key,t.metadata
  from app.user_settings s join app.model_entries m on m.id=s.default_model_entry_id
  join app.model_connections c on c.id=m.connection_id join mastra.mastra_threads t on t."resourceId"=s.user_id`)
  ).rows
}
function settings({ db }: BackendPools) {
  return new SettingsStore(
    { userId },
    {
      db,
      credentials,
      modelTester: async ({ models }) =>
        models.map(({ modelId }) => ({ modelId, success: true })),
    },
  )
}
test('0016 增量迁移后旧绑定可用，升级前后两份备份可独立恢复', async t => {
  const container = testContainer()
  function postgres(command: string, args: string[], input?: Buffer) {
    return execFileSync(
      'docker',
      ['exec', '-i', container, command, '-U', 'postgres', ...args],
      { input, maxBuffer: 16 * 1024 * 1024 },
    )
  }
  function temporaryDatabase(backup?: Buffer) {
    const name = 'ai_test_' + randomUUID().replaceAll('-', '')
    postgres('createdb', ['-O', 'feynman_app', name])
    const url = new URL(databaseEnv.DATABASE_URL)
    url.pathname = '/' + name
    const pools = createDatabasePools({
      ...databaseEnv,
      DATABASE_URL: url.href,
    })
    t.after(async () => {
      await pools.close()
      postgres('dropdb', [name])
    })
    if (backup) postgres('pg_restore', ['--exit-on-error', '-d', name], backup)
    return { pools, dump: () => postgres('pg_dump', ['-Fc', name]) }
  }
  const { pools, dump } = temporaryDatabase()
  await migrate(pools, 0, 16)
  await seed(pools)
  const before = await bindings(pools)
  assert.equal(before.length, 1)
  const original = dump()
  await migrate(pools, 17, 18)
  assert.deepEqual(await bindings(pools), before)
  assert.equal(await verifyStoredCredentials(pools.db, credentials), 3)
  const store = settings(pools)
  assert.equal((await store.getSettings()).searchSettings.active, 'deepseek')
  assert.equal(await store.webSearchApiKey(), 'old-search')
  const { settings: next } = await store.connectServices(
    5,
    {
      provider: 'bailian',
      modelIds: ['qwen3.8-flash'],
      webSearch: false,
      speech: false,
      credentials: { shared: { connectionId: 'speech:bailian' } },
    },
    new AbortController().signal,
  )
  assert.equal(next.version, 6)
  assert.equal(next.models.length, 2)
  const added = next.models.find(m => m.modelId === 'qwen3.8-flash')!
  const restored = temporaryDatabase(dump()).pools
  assert.deepEqual(await bindings(restored), before)
  assert.equal(await verifyStoredCredentials(restored.db, credentials), 4)
  await assert.rejects(
    verifyStoredCredentials(
      restored.db,
      createCredentials(randomBytes(32).toString('base64')),
    ),
  )
  const after = settings(restored)
  assert.equal((await after.runtimeModel(ref, 'high')).apiKey, 'old-model')
  assert.equal(
    (
      await after.runtimeModel({
        modelEntryId: added.id,
        connectionId: added.connectionId,
      })
    ).apiKey,
    'old-speech',
  )
  assert.equal(await after.webSearchApiKey(), 'old-search')
  assert.equal((await after.getSettings()).version, 6)
  await restored.appPool.query(
    "update app.model_entries set base_url='https://unrelated.invalid' where id=$1",
    [added.id],
  )
  await assert.rejects(
    after.runtimeModel({
      modelEntryId: added.id,
      connectionId: added.connectionId,
    }),
    { status: 409 },
  )
  const rollback = temporaryDatabase(original).pools
  assert.deepEqual(await bindings(rollback), before)
  const { rows } = await rollback.appPool.query(
    `select version, to_regclass('app.web_search_settings') as relation,encrypted_api_key from app.user_settings join app.speech_settings using(user_id)`,
  )
  assert.equal(rows[0].version, 5)
  assert.equal(rows[0].relation, null)
  assert.equal(
    credentials.open(
      { userId, purpose: 'speech', id: 'bailian' },
      rows[0].encrypted_api_key,
    ),
    'old-speech',
  )
})
