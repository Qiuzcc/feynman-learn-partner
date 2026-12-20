import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { inArray } from 'drizzle-orm'
import {
  clearLegacyWorkingMemory,
  assertLocalDevelopment,
} from '../../../src/cli/clear-legacy-working-memory'
import { user } from '../../../src/db/schema'
import { createIsolatedStorage } from '../../helpers/isolated-storage'
import { databaseEnv, prepareIdentityDatabase } from '../../helpers/postgres'

test('仅允许在本机开发环境清理', () => {
  const local = { ...databaseEnv, BACKEND_BASE_URL: 'http://127.0.0.1:4111' }
  assert.doesNotThrow(() => assertLocalDevelopment(local))
  for (const overrides of [
    { SELFHOST_MODE: '1' },
    { NODE_ENV: 'production' },
    { BACKEND_BASE_URL: 'https://example.com' },
    { DATABASE_URL: databaseEnv.DATABASE_URL.replace('127.0.0.1', 'postgres') },
    { DATABASE_URL: databaseEnv.DATABASE_URL + '?host=postgres' },
  ]) {
    assert.throws(() => assertLocalDevelopment({ ...local, ...overrides }))
  }
})

test('两次清理只命中旧模板一次', async () => {
  const pools = await prepareIdentityDatabase()
  const isolated = createIsolatedStorage()
  const storage = isolated.createStore()
  const legacy = randomUUID()
  const current = randomUUID()
  const empty = randomUUID()
  const absent = randomUUID()
  const other = randomUUID()
  const ids = [legacy, current, empty, absent]
  const threadId = randomUUID()
  const markdown =
    '# 用户资料\n- 姓名：小林\n- 偏好：图解\n- 最近在学习的知识主题：网络'
  const json = '{"name": "小林", "learningTopics": ["TCP"]}'
  try {
    await storage.init()
    const store = await storage.getStore('memory')
    assert.ok(store)
    const db = pools.db
    await db
      .insert(user)
      .values(
        ids.map(id => ({ id, name: 'test', email: id + '@test.invalid' })),
      )
    const now = new Date()
    for (const [id, workingMemory] of [
      [legacy, markdown],
      [current, json],
      [empty, ''],
      [other, markdown],
    ] as const) {
      await store.saveResource({
        resource: {
          id,
          workingMemory,
          metadata: { keep: true },
          createdAt: now,
          updatedAt: now,
        },
      })
    }
    await store.saveThread({
      thread: {
        id: threadId,
        resourceId: legacy,
        title: 'lesson',
        createdAt: now,
        updatedAt: now,
      },
    })
    await store.saveMessages({
      messages: [
        {
          id: randomUUID(),
          threadId,
          resourceId: legacy,
          role: 'user',
          createdAt: now,
          content: { format: 2, parts: [{ type: 'text', text: 'message' }] },
        },
      ],
    })
    const observation = await store.initializeObservationalMemory({
      threadId,
      resourceId: legacy,
      scope: 'thread',
      config: {},
    })
    await store.updateActiveObservations({
      id: observation.id,
      observations: 'observed',
      tokenCount: 1,
      lastObservedAt: now,
    })
    const read = (resourceId: string) => store.getResourceById({ resourceId })
    const untouched = await Promise.all(
      [current, empty, absent, other].map(read),
    )
    assert.equal(await clearLegacyWorkingMemory({ db, store, apply: false }), 1)
    assert.equal((await read(legacy))?.workingMemory, markdown)
    const apply = () => clearLegacyWorkingMemory({ db, store, apply: true })
    const clearTwice = async () => [await apply(), await apply()]
    assert.deepEqual(await clearTwice(), [1, 0])
    const cleaned = await read(legacy)
    assert.ok(cleaned)
    assert.ok(!cleaned.workingMemory)
    assert.deepEqual(cleaned.metadata, { keep: true })
    assert.deepEqual(
      await Promise.all([current, empty, absent, other].map(read)),
      untouched,
    )
    assert.equal(
      (await store.getObservationalMemory(threadId, legacy))
        ?.activeObservations,
      'observed',
    )
    assert.deepEqual(
      (await store.listMessages({ threadId, resourceId: legacy })).messages[0]
        ?.content.parts,
      [{ type: 'text', text: 'message' }],
    )
    // 旧版允许自由格式 Markdown，并未要求使用模板中的固定标题。
    for (const workingMemory of [
      '## 用户资料\n- 姓名：小林',
      '- 姓名：小林',
      '偏好图解',
    ]) {
      await store.updateResource({ resourceId: legacy, workingMemory })
      assert.equal(
        await clearLegacyWorkingMemory({ db, store, apply: false }),
        1,
      )
      assert.equal((await read(legacy))?.workingMemory, workingMemory)
      assert.deepEqual(await clearTwice(), [1, 0])
      assert.ok(!(await read(legacy))?.workingMemory)
    }
    for (const workingMemory of [' \n ', 'null', '["TCP"]', '{"other":true}']) {
      await store.updateResource({ resourceId: legacy, workingMemory })
      assert.equal(await apply(), 0)
      assert.equal((await read(legacy))?.workingMemory, workingMemory)
    }
    // 模拟扫描后、新版写入先取得资源锁，清理必须重新判断。
    await store.updateResource({ resourceId: legacy, workingMemory: markdown })
    const count = await clearLegacyWorkingMemory({
      db,
      apply: true,
      store: {
        getResourceById: args => store.getResourceById(args),
        async mergeResourceWorkingMemory(args) {
          await store.updateResource({
            resourceId: args.resourceId,
            workingMemory: json,
          })
          return store.mergeResourceWorkingMemory(args)
        },
      },
    })
    assert.equal(count, 0)
    assert.equal((await read(legacy))?.workingMemory, json)
  } finally {
    await pools.db.delete(user).where(inArray(user.id, ids))
    await storage.close()
    await isolated.close()
    await pools.close()
  }
})
