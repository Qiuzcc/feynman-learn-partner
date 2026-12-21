import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { prepareBackendDatabase } from '../../helpers/backend'
import {
  user,
  speechSettings,
  bailianCredentials,
  webSearchSettings,
} from '../../../src/db/schema'
import { createCredentials } from '../../../src/services/settings/credentials'
import {
  resolveBailianCredential,
  bindBailianCredential,
} from '../../../src/services/settings/bailian-credentials'

test('旧语音凭据按空间共享，回滚保留原密文，引用受归属保护', async () => {
  const pools = await prepareBackendDatabase(),
    db = pools.db,
    userId = randomUUID()
  const credentials = createCredentials(randomBytes(32).toString('base64'))
  const owner = { userId, credentials },
    source = { connectionId: 'speech:bailian' }
  try {
    await db
      .insert(user)
      .values({
        id: userId,
        email: userId + '@test.invalid',
        name: 'test',
        emailVerified: true,
      })
    const encryptedApiKey = credentials.seal(
      { userId, purpose: 'speech', id: 'bailian' },
      'fake-test',
    )
    await db
      .insert(speechSettings)
      .values({
        userId,
        provider: 'bailian',
        workspaceId: 'ws-test',
        encryptedApiKey,
      })
    const resolved = await resolveBailianCredential(db, owner, source)
    await assert.rejects(
      db.transaction(async tx => {
        await bindBailianCredential(tx, owner, resolved)
        throw Error('rollback')
      }),
      /rollback/,
    )
    const speech = async () =>
      (
        await db
          .select()
          .from(speechSettings)
          .where(eq(speechSettings.userId, userId))
      )[0]!
    assert.equal((await speech()).encryptedApiKey, encryptedApiKey)
    const id = await db.transaction(tx =>
      bindBailianCredential(tx, owner, resolved),
    )
    assert.equal((await speech()).bailianCredentialId, id)
    await db
      .insert(webSearchSettings)
      .values({ userId, provider: 'bailian', bailianCredentialId: id })
    assert.equal(
      (await resolveBailianCredential(db, owner, { connectionId: id })).apiKey,
      'fake-test',
    )
    await assert.rejects(
      resolveBailianCredential(
        db,
        { ...owner, userId: randomUUID() },
        { connectionId: id },
      ),
    )
    await assert.rejects(
      resolveBailianCredential(db, owner, { connectionId: id }, 'ws-other'),
    )
    await assert.rejects(
      resolveBailianCredential(db, owner, {
        workspaceId: 'invalid.example',
        apiKey: 'fake',
      }),
    )
    await assert.rejects(
      db.delete(bailianCredentials).where(eq(bailianCredentials.id, id)),
    )
  } finally {
    await db.delete(user).where(eq(user.id, userId))
    await pools.close()
  }
})
