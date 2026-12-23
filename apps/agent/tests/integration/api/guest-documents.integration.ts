import assert from 'node:assert/strict'
import test from 'node:test'
import { seedGuest } from '../../helpers/guest'
import { prepareIdentityDatabase } from '../../helpers/postgres'
import { documentsFor } from '../../../src/services/document/documents'
test('并发导入不超过五篇，满库允许编辑、删除后再导入', async t => {
  const pools = await prepareIdentityDatabase(),
    owner = await seedGuest(pools.db)
  t.after(async () => {
    await pools.appPool.query('delete from auth."user" where id=$1', [
      owner.userId,
    ])
    await pools.close()
  })
  const store = documentsFor(owner, pools.db)
  const add = () => store.importMarkdown({ fileName: 'test.md', content: '答' })
  const first = await add()
  await Promise.all([add(), add(), add()])
  const results = await Promise.allSettled([add(), add()])
  assert.equal(results.filter(x => x.status === 'fulfilled').length, 1)
  assert.equal(
    results.find(x => x.status === 'rejected')?.reason.message,
    'guest_library_full',
  )
  await store.update(first.id, '🍎'.repeat(20000))
  await assert.rejects(
    store.update(first.id, '语'.repeat(20001)),
    /guest_document_too_long/,
  )
  await store.delete(first.id)
  await add()
})
