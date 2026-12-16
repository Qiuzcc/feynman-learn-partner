import { createDatabasePools } from '../db/pools'
import { prepareIdentityDatabase } from '../db/test-postgres'

export type BackendPools = Awaited<ReturnType<typeof prepareIdentityDatabase>>

export async function prepareBackendDatabase(): Promise<BackendPools> {
  return prepareIdentityDatabase()
}

export async function registerClient(url: string, suffix = crypto.randomUUID()) {
  const email = `backend-${suffix}@test.invalid`
  const password = 'test-password-only'
  const response = await fetch(`${url}/auth/sign-up/email`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: url },
    body: JSON.stringify({ email, password, name: suffix }),
  })
  const cookie = response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ')
  return { cookie, email, response }
}
