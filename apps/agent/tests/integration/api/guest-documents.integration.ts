import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { seedGuest } from '../../helpers/guest'
import { prepareIdentityDatabase } from '../../helpers/postgres'
import { documentsFor } from '../../../src/services/document/documents'

async function guestStore(t: TestContext) {
  const pools = await prepareIdentityDatabase(),
    owner = await seedGuest(pools.db)
  t.after(async () => {
    await pools.appPool.query('delete from auth."user" where id=$1', [
      owner.userId,
    ])
    await pools.close()
  })
  return documentsFor(owner, pools.db)
}

test('游客单篇可导入 20 万个 Unicode 码点，超过上限不入库', async t => {
  const store = await guestStore(t)
  const fileName = '笔记.md'
  const content = '🍎'.repeat(200_000)
  const doc = await store.importMarkdown({ fileName, content })
  assert.equal(doc.content, content)
  await assert.rejects(
    store.importMarkdown({ fileName, content: content + '字' }),
    { status: 400 },
  )
  const docs = await store.list({ tab: 'recent', sort: 'recent', query: '' })
  assert.deepEqual(
    docs.map(item => item.id),
    [doc.id],
  )
})

test('并发导入不超过五篇，满库允许编辑、删除后再导入', async t => {
  const store = await guestStore(t)
  const add = () => store.importMarkdown({ fileName: 'test.md', content: '答' })
  const first = await add()
  await Promise.all([add(), add(), add()])
  const results = await Promise.allSettled([add(), add()])
  assert.equal(results.filter(x => x.status === 'fulfilled').length, 1)
  assert.equal(
    results.find(x => x.status === 'rejected')?.reason.message,
    'guest_library_full',
  )
  await store.rename(first.id, '已满时改名')
  const content = '语'.repeat(200_000)
  assert.equal((await store.update(first.id, content)).title, '已满时改名')
  await assert.rejects(store.update(first.id, content + '字'), { status: 400 })
  assert.equal((await store.visit(first.id)).content, content)
  await assert.rejects(
    store.importMarkdown({
      fileName: '第六篇.md',
      content: '字'.repeat(22_718),
    }),
    /guest_library_full/,
  )
  await store.delete(first.id)
  await add()
})
