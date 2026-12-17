import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { prepareIdentityDatabase, run } from '../../tests/helpers/postgres'

test('重复迁移保留认证关系，观测库不包含认证表', async t => {
  const pools = await prepareIdentityDatabase()
  const db = pools.appPool
  t.after(() => pools.close())
  const tables =
    "select table_name from information_schema.tables where table_schema='auth' order by table_name"
  assert.deepEqual(
    (await db.query(tables)).rows.map(r => r.table_name),
    ['account', 'session', 'user', 'verification'],
  )
  assert.deepEqual((await pools.observabilityPool.query(tables)).rows, [])
  const id = randomUUID()
  const email = `${id}@example.invalid`
  const insertUser = 'insert into auth."user" (id,name,email) values ($1,$1,$2)'
  const insertSession =
    "insert into auth.session (id,user_id,token,expires_at) values ($1,$2,$3,now()+interval '1 hour')"
  await db.query(insertUser, [id, email])
  try {
    await db.query(insertSession, [id, id, randomUUID()])
    await assert.rejects(db.query(insertUser, [randomUUID(), email]), {
      code: '23505',
    })
    await assert.rejects(
      db.query(insertSession, [randomUUID(), randomUUID(), randomUUID()]),
      { code: '23503' },
    )
    run('db:migrate')
    assert.equal(
      (await db.query('select id from auth.session where user_id=$1', [id]))
        .rowCount,
      1,
    )
  } finally {
    await db.query('delete from auth."user" where id=$1', [id])
  }
  assert.equal(
    (await db.query('select id from auth.session where user_id=$1', [id]))
      .rowCount,
    0,
  )
})
