import assert from 'node:assert/strict'
import test from 'node:test'
import { seedGuest } from '../../helpers/guest'
import { prepareIdentityDatabase } from '../../helpers/postgres'
import { documentsFor } from '../../../src/services/document/documents'
import { sessionsFor } from '../../../src/services/retelling/sessions'
import { createSaveReport } from '../../../src/services/retelling/reports'
import { PublicServiceError } from '../../../src/services/guest/errors'
test('复述评估缺配置或配额时保留转写并释放认领', async t => {
  const pools = await prepareIdentityDatabase(),
    owner = await seedGuest(pools.db)
  t.after(async () => {
    await pools.appPool.query('delete from auth."user" where id=$1', [
      owner.userId,
    ])
    await pools.close()
  })
  const doc = await documentsFor(owner, pools.db).importMarkdown({
    fileName: 'test.md',
    content: 'sample',
  })
  const sessions = sessionsFor(owner, pools.db)
  const { id, revision } = await sessions.create({
    documentId: doc.id,
    mode: 'closed',
  })
  const { epoch } = await sessions.begin(id, revision, 'new')
  await sessions.append(id, epoch, 1, '我的复述', 100)
  const session = await sessions.seal(id, epoch, 'pause')
  for (const code of [
    'public_service_unavailable',
    'public_quota_exhausted',
  ] as const) {
    const save = createSaveReport(pools.db, async () => {
      throw new PublicServiceError('model', code)
    })
    await assert.rejects(save(owner, id, session.transcriptVersion), { code })
  }
  assert.deepEqual(await sessions.get(id), session)
})
