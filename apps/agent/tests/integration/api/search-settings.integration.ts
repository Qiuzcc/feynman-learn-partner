import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { prepareBackendDatabase } from '../../helpers/backend'
import { user, userSettings } from '../../../src/db/schema'
import {
  readSearchSettings,
  writeSearchSettings,
} from '../../../src/services/settings/search-settings'

test('搜索按用户保存，追加不替换选择', async () => {
  const pools = await prepareBackendDatabase()
  const id = randomUUID(),
    db = pools.db
  try {
    await db
      .insert(user)
      .values({
        id,
        name: 'test',
        email: id + '@test.invalid',
        emailVerified: true,
      })
    await db.insert(userSettings).values({ userId: id })
    assert.equal((await readSearchSettings(db, id)).active, null)
    for (const provider of ['deepseek', 'volcengine', 'volcengine'] as const) {
      await db.transaction(tx =>
        writeSearchSettings(
          tx,
          id,
          {
            provider,
            encryptedApiKey: 'test-only',
            nonce: 'nonce',
            status: 'connected',
          },
          false,
        ),
      )
    }
    const data = await readSearchSettings(db, id)
    assert.equal(data.active, 'deepseek')
    assert.equal(data.providers.length, 2)
    assert(!JSON.stringify(data).includes('test-only'))
    assert.equal(
      (await readSearchSettings(db, randomUUID())).providers.length,
      0,
    )
  } finally {
    await db.delete(user).where(eq(user.id, id))
    await pools.close()
  }
})
import { readFileSync } from 'node:fs'
import { sql } from 'drizzle-orm'

test('迁移 SQL 仅回填已有凭据，重复执行保留用户选择', async () => {
  const pools = await prepareBackendDatabase()
  const ids = [randomUUID(), randomUUID()]
  const [id, empty] = ids as [string, string]
  const db = pools.db
  try {
    for (const uid of ids) {
      await db
        .insert(user)
        .values({
          id: uid,
          name: 'test',
          email: uid + '@test.invalid',
          emailVerified: true,
        })
      await db.insert(userSettings).values({ userId: uid })
    }
    await db
      .update(userSettings)
      .set({ webSearchEncryptedApiKey: 'cipher', webSearchNonce: 'nonce' })
      .where(eq(userSettings.userId, id))
    const statements = readFileSync(
      new URL('../../../drizzle/0017_search_settings.sql', import.meta.url),
      'utf8',
    )
      .split('--> statement-breakpoint')
      .slice(-2)
    await db.transaction(async tx => {
      for (let i = 0; i < 2; i++)
        for (const stmt of statements) await tx.execute(sql.raw(stmt))
      const after = await readSearchSettings(tx, id)
      assert.equal(after.active, 'deepseek')
      assert.equal(after.providers.length, 1)
      assert.equal((await readSearchSettings(tx, empty)).active, null)
      await writeSearchSettings(
        tx,
        id,
        { provider: 'volcengine', encryptedApiKey: 'cipher', nonce: 'nonce' },
        true,
      )
      for (const stmt of statements) await tx.execute(sql.raw(stmt))
      assert.equal((await readSearchSettings(tx, id)).active, 'volcengine')
    })
    await assert.rejects(
      db
        .update(userSettings)
        .set({ activeWebSearchProvider: 'deepseek' })
        .where(eq(userSettings.userId, empty)),
    )
  } finally {
    for (const uid of ids) await db.delete(user).where(eq(user.id, uid))
    await pools.close()
  }
})
