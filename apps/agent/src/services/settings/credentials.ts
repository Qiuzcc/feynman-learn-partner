import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

export type Scope = {
  userId: string
  purpose: 'model' | 'search' | 'speech' | 'bailian'
  id: string
}
type Envelope = { version: 1; nonce: string; tag: string; ciphertext: string }

function decode(value: string, length?: number) {
  if (
    !value ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
      value,
    )
  )
    throw new Error('Invalid credential envelope')
  const bytes = Buffer.from(value, 'base64')
  if (
    bytes.toString('base64') !== value ||
    (length !== undefined && bytes.length !== length)
  )
    throw new Error('Invalid credential envelope')
  return bytes
}

export function createCredentials(encodedKey: string) {
  const key = decode(encodedKey, 32)
  const aad = (scope: Scope) =>
    Buffer.from(JSON.stringify([scope.userId, scope.purpose, scope.id]))
  return {
    seal(scope: Scope, value: string) {
      const nonce = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, nonce, {
        authTagLength: 16,
      })
      cipher.setAAD(aad(scope))
      const ciphertext = Buffer.concat([
        cipher.update(value, 'utf8'),
        cipher.final(),
      ])
      const envelope: Envelope = {
        version: 1,
        nonce: nonce.toString('base64'),
        tag: cipher.getAuthTag().toString('base64'),
        ciphertext: ciphertext.toString('base64'),
      }
      return JSON.stringify(envelope)
    },
    open(scope: Scope, encoded: string) {
      const envelope = JSON.parse(encoded) as Envelope
      if (envelope.version !== 1) throw new Error('Invalid credential envelope')
      const decipher = createDecipheriv(
        'aes-256-gcm',
        key,
        decode(envelope.nonce, 12),
        { authTagLength: 16 },
      )
      decipher.setAAD(aad(scope))
      decipher.setAuthTag(decode(envelope.tag, 16))
      return Buffer.concat([
        decipher.update(decode(envelope.ciphertext)),
        decipher.final(),
      ]).toString('utf8')
    },
  }
}
