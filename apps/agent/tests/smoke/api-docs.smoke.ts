import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { chromium } from 'playwright'
import { eq } from 'drizzle-orm'
import { mountApiDocs } from '../../dev/api-docs'
import { startBackend } from '../../src/api/server'
import { user } from '../../src/db/schema'
import { prepareBackendDatabase } from '../helpers/backend'
const baseURL = 'http://127.0.0.1:4292'
const email = 'docs-' + randomUUID() + '@test.invalid'
const pools = await prepareBackendDatabase()
try {
  const server = await startBackend({
    pools,
    baseURL,
    origins: [baseURL],
    registrationOpen: true,
    secret: randomBytes(32).toString('hex'),
    encryptionKey: randomBytes(32).toString('base64'),
    mountApiDocs,
  })
  try {
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage({ baseURL })
      const external: string[] = []
      const errors: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      await page.route('**/*', route => {
        const url = new URL(route.request().url())
        if (url.origin === baseURL) return route.continue()
        external.push(url.origin)
        return route.abort()
      })
      const result = await page.goto('/docs')
      assert.equal(result?.status(), 200)
      await page
        .getByText('获取当前用户和资源标识', { exact: true })
        .first()
        .waitFor()
      assert.equal((await page.request.get('/identity')).status(), 401)
      const signup = await page.request.post('/auth/sign-up/email', {
        headers: { origin: baseURL },
        data: {
          name: 'Docs test',
          email,
          password: randomBytes(24).toString('hex'),
        },
      })
      assert.equal(signup.ok(), true)
      page.setDefaultTimeout(6000)
      await page
        .getByText('获取当前用户和资源标识', { exact: true })
        .first()
        .click()
      await page
        .getByRole('button')
        .filter({ hasText: 'Test Request (get /identity)' })
        .first()
        .click()
      const [identity] = await Promise.all([
        page.waitForResponse(res => res.url() === baseURL + '/identity'),
        page.getByRole('button', { name: /^Send/ }).first().click(),
      ])
      assert.equal(identity.status(), 200)
      const { userId } = await identity.json()
      const statuses = await page.evaluate(async id => {
        const key = 'X-Expected-User-Id'
        const settings = await fetch('/settings', { headers: { [key]: id } })
        const { version } = await settings.json()
        const wrong = await fetch('/settings', { headers: { [key]: 'wrong' } })
        const stale = await fetch('/settings/workflow-models', {
          method: 'PUT',
          headers: {
            [key]: id,
            'If-Match': JSON.stringify(String(version + 1)),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ mode: 'follow' }),
        })
        return [
          settings.status,
          wrong.status,
          (await wrong.json()).error,
          stale.status,
          (await stale.json()).error,
        ]
      }, userId)
      assert.deepEqual(statuses, [
        200,
        409,
        'identity_changed',
        409,
        'Settings version conflict',
      ])
      assert.deepEqual(external, [])
      assert.deepEqual(errors, [])
      console.log('Scalar, session, expected user and If-Match checks passed')
    } finally {
      await browser.close()
    }
  } finally {
    await server.close()
  }
} finally {
  try {
    await pools.db.delete(user).where(eq(user.email, email))
  } finally {
    await pools.close()
  }
}
