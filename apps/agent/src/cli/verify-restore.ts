import { openServiceKey } from '../services/settings/bailian-credentials'
import { searchScope } from '../services/settings/search-settings'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { createDatabasePools } from '../db/pools'
import {
  speechSettings,
  modelConnections,
  webSearchSettings,
} from '../db/schema'
import { readBackendConfig } from '../config/env'
import { createCredentials } from '../services/settings/credentials'

const digest = z.string().regex(/^[0-9a-f]{64}$/)
const manifest = z
  .object({
    version: z.literal(1),
    postgres: z.literal(17),
    source: z.string().min(1),
    createdAt: z.iso.datetime(),
    build: digest,
    auth: digest,
    encryption: digest,
    feynman_app: digest,
    feynman_observability: digest,
  })
  .strict()
const hash = (s: string) => createHash('sha256').update(s).digest('hex')

async function run() {
  const [mode, source, app, obs] = process.argv.slice(2)
  const env: NodeJS.ProcessEnv = {}
  if (mode === 'fingerprint') {
    for (const entry of z
      .array(z.string())
      .parse(JSON.parse(readFileSync(0, 'utf8')))) {
      const split = entry.indexOf('=')
      if (split > 0 && entry.startsWith('BACKEND_'))
        env[entry.slice(0, split)] = entry.slice(split + 1)
    }
  }
  const config = readBackendConfig(mode === 'fingerprint' ? env : process.env)
  const build = readFileSync(
    new URL('./build-id', import.meta.url),
    'utf8',
  ).trim()
  const auth = hash(config.secret)
  const encryption = hash(config.encryptionKey)
  if (mode === 'fingerprint') {
    console.log(
      JSON.stringify(
        manifest.parse({
          version: 1,
          postgres: 17,
          source,
          createdAt: new Date().toISOString(),
          build,
          auth,
          encryption,
          feynman_app: app,
          feynman_observability: obs,
        }),
      ),
    )
    return
  }
  const expected = manifest.parse(JSON.parse(readFileSync(0, 'utf8')))
  if (
    expected.build !== build ||
    expected.auth !== auth ||
    expected.encryption !== encryption
  )
    throw Error()
  if (mode === 'preflight') {
    if (
      expected.feynman_app !== app ||
      expected.feynman_observability !== obs ||
      expected.source === source
    )
      throw Error()
    return
  }
  if (mode !== 'check') throw Error()
  const credentials = createCredentials(config.encryptionKey)
  const pools = createDatabasePools(process.env)
  try {
    let verified = 0
    for (const row of await pools.db.select().from(modelConnections)) {
      await openServiceKey(
        pools.db,
        credentials,
        { userId: row.userId, id: row.id, purpose: 'model' },
        row,
      )
      verified++
    }
    for (const row of await pools.db.select().from(webSearchSettings)) {
      await openServiceKey(
        pools.db,
        credentials,
        searchScope(row.userId, row.provider),
        row,
      )
      verified++
    }
    for (const row of await pools.db.select().from(speechSettings)) {
      await openServiceKey(
        pools.db,
        credentials,
        { userId: row.userId, id: row.provider, purpose: 'speech' },
        row,
      )
      verified++
    }
    console.log('Verified credentials:', verified)
  } finally {
    await pools.close()
  }
}
run().catch(() => {
  console.error(
    'Restore verification failed: manifest, build, key, checksum or database mismatch',
  )
  process.exitCode = 1
})
