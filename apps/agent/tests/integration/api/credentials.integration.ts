import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { createCredentials } from '../../../src/services/settings/credentials'

const scope = {
  userId: 'user-a',
  purpose: 'model',
  id: 'connection-a',
} as const

test('同值随机化且不可跨用户或用途解密', () => {
  const encoded = randomBytes(32).toString('base64')
  const credentials = createCredentials(encoded)
  const marker = 'synthetic-credential-marker'
  const first = credentials.seal(scope, marker)
  const second = credentials.seal(scope, marker)
  assert.equal(first === second, false)
  assert.equal(credentials.open(scope, first), marker)
  assert.equal(JSON.parse(first).version, 1)
  assert.equal(JSON.parse(first).nonce.length, 16)
  assert.equal(JSON.parse(first).tag.length, 24)
  assert.throws(() => credentials.open({ ...scope, userId: 'user-b' }, first))
  assert.throws(() => credentials.open({ ...scope, purpose: 'search' }, first))
  assert.throws(() =>
    createCredentials(randomBytes(32).toString('base64')).open(scope, first),
  )
  const damaged = JSON.parse(first)
  damaged.tag = 'A'.repeat(24)
  assert.throws(() => credentials.open(scope, JSON.stringify(damaged)))
  assert.throws(() => createCredentials('not-base64!'))
  assert.throws(() => createCredentials(randomBytes(16).toString('base64')))
  assert.throws(() => credentials.open(scope, '{}'))
  assert.equal(
    credentials.open(scope, createCredentials(encoded).seal(scope, marker)),
    marker,
  )
})
