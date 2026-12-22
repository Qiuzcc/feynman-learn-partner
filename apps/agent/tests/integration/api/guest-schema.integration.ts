import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { prepareIdentityDatabase } from '../../helpers/postgres'

test('正式身份默认值与公共凭据、用量约束', async t => {
  const pools = await prepareIdentityDatabase()
  t.after(() => pools.close())
  const db = pools.appPool,
    id = randomUUID()
  const result = await db.query(
    'insert into auth."user"(id,name,email) values($1,$1,$1) returning is_anonymous',
    [id],
  )
  try {
    assert.equal(result.rows[0].is_anonymous, false)
    await db.query('update auth."user" set is_anonymous=true where id=$1', [id])
    const insert =
      "insert into app.model_connections(id,user_id,provider_id,provider_name,base_url,credential_source,nonce) values($1,$1,'deepseek','DeepSeek','https://api.deepseek.com','public',$2)"
    await assert.rejects(db.query(insert, [id, 'nonce']), { code: '23514' })
    await db.query(insert, [id, null])
    await assert.rejects(
      db.query('insert into app.guest_workspaces(user_id) values($1)', [
        randomUUID(),
      ]),
      { code: '23503' },
    )
    const usage =
      "insert into app.public_usage_daily(day,service,scope,subject,used) values(current_date,'model','user',$1,$2)"
    await assert.rejects(db.query(usage, [id, -1]), { code: '23514' })
    await db.query(usage, [id, 1])
    await assert.rejects(db.query(usage, [id, 1]), { code: '23505' })
  } finally {
    await db.query('delete from auth."user" where id=$1', [id])
    await db.query('delete from app.public_usage_daily where subject=$1', [id])
  }
})
