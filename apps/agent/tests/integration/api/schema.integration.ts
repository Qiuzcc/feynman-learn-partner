import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { databaseEnv, run, testContainer } from '../../helpers/postgres'
import { createDatabasePools } from '../../../src/db/pools'

async function insertUser(
  pools: Awaited<ReturnType<typeof createDatabasePools>>,
  id: string,
) {
  await pools.db.insert((await import('../../../src/db/schema')).user).values({
    id,
    name: id,
    email: `${id}@test.invalid`,
    emailVerified: true,
  })
}

test('重复迁移保留数据且拒绝跨用户引用', async () => {
  testContainer()
  run('db:migrate')
  run('db:migrate')
  const pools = createDatabasePools(databaseEnv)
  const owner = randomUUID()
  const other = randomUUID()
  const connection = randomUUID()
  const entry = randomUUID()
  const thread = randomUUID()
  const execution = randomUUID()
  const knowledgeRun = randomUUID()
  try {
    await insertUser(pools, owner)
    await insertUser(pools, other)
    const { rows } = await pools.appPool.query(
      "select table_name from information_schema.tables where table_schema='app' order by table_name",
    )
    assert.deepEqual(
      rows
        .map(row => row.table_name)
        .filter(name => name !== 'thread_executions'),
      [
        'bailian_credentials',
        'conversation_folders',
        'conversation_organization',
        'guest_workspaces',
        'knowledge_documents',
        'knowledge_runs',
        'model_connections',
        'model_entries',
        'public_usage_daily',
        'public_usage_reservations',
        'retelling_reports',
        'retelling_segments',
        'retelling_sessions',
        'speech_settings',
        'user_settings',
        'web_search_settings',
      ],
    )
    const folder = randomUUID()
    const addFolder = (id: string, uid: string, name: string) =>
      pools.appPool.query(
        'insert into app.conversation_folders(id,user_id,name) values ($1,$2,$3)',
        [id, uid, name],
      )
    await addFolder(folder, owner, 'Test')
    await assert.rejects(addFolder(randomUUID(), owner, 'TEST'), {
      code: '23505',
    })
    await addFolder(randomUUID(), other, 'test')
    await assert.rejects(
      pools.appPool.query(
        'insert into app.conversation_organization(user_id,thread_id,folder_id) values ($1,$2,$3)',
        [other, thread, folder],
      ),
      { code: '23503' },
    )
    await pools.db
      .insert((await import('../../../src/db/schema')).modelConnections)
      .values({
        id: connection,
        userId: owner,
        providerId: 'local',
        providerName: 'Local',
        baseUrl: 'http://127.0.0.1/v1',
        encryptedApiKey: 'sealed',
        nonce: 'nonce',
      })
    await pools.db
      .insert((await import('../../../src/db/schema')).modelEntries)
      .values({
        id: entry,
        userId: owner,
        connectionId: connection,
        providerId: 'local',
        providerName: 'Local',
        baseUrl: 'http://127.0.0.1/v1',
        modelId: 'model',
      })
    await pools.db
      .insert((await import('../../../src/db/schema')).userSettings)
      .values({
        userId: owner,
        defaultModelEntryId: entry,
      })
    await pools.db
      .insert((await import('../../../src/db/schema')).knowledgeRuns)
      .values({
        id: knowledgeRun,
        userId: owner,
        threadId: thread,
        anchorMessageId: null,
        modelEntryId: entry,
        connectionId: connection,
        status: 'running',
      })
    await pools.db
      .insert((await import('../../../src/db/schema')).knowledgeDocuments)
      .values({
        id: randomUUID(),
        userId: owner,
        threadId: thread,
        runId: knowledgeRun,
        title: 'title',
        content: 'body',
      })
    const states: string[] = []
    const attempt = async (sql: string, values: unknown[]) => {
      try {
        await pools.appPool.query(sql, values)
      } catch (error) {
        states.push((error as { code: string }).code)
      }
    }
    await attempt(
      'insert into app.model_entries (id,user_id,connection_id,provider_id,provider_name,base_url,model_id) values ($1,$2,$3,$4,$5,$6,$7)',
      [
        randomUUID(),
        other,
        connection,
        'local',
        'Local',
        'http://127.0.0.1/v1',
        'other',
      ],
    )
    await attempt(
      'insert into app.user_settings (user_id,default_model_entry_id) values ($1,$2)',
      [other, entry],
    )
    await attempt(
      'insert into app.knowledge_documents (id,user_id,thread_id,run_id,title,content) values ($1,$2,$3,$4,$5,$6)',
      [randomUUID(), other, thread, knowledgeRun, 'title', 'body'],
    )
    assert.deepEqual(states, ['23503', '23503', '23503'])
    await pools.db
      .insert((await import('../../../src/db/schema')).modelConnections)
      .values({
        id: randomUUID(),
        userId: other,
        providerId: 'local',
        providerName: 'Local',
        baseUrl: 'http://127.0.0.1/v1',
        encryptedApiKey: 'other',
        nonce: 'other',
      })
    run('db:migrate')
    const { rows: preserved } = await pools.appPool.query(
      'select content from app.knowledge_documents where user_id=$1',
      [owner],
    )
    assert.deepEqual(preserved, [{ content: 'body' }])
    const { rows: observability } = await pools.observabilityPool.query(
      "select count(*)::int as count from information_schema.tables where table_schema='app'",
    )
    assert.equal(observability[0].count, 0)
  } finally {
    await pools.db
      .delete((await import('../../../src/db/schema')).user)
      .where(
        (await import('drizzle-orm')).inArray(
          (await import('../../../src/db/schema')).user.id,
          [owner, other],
        ),
      )
    await pools.close()
  }
})
