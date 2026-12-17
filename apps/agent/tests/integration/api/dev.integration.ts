import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { databaseEnv } from '../../helpers/postgres'

for (const key of ['BACKEND_BASE_URL', 'BACKEND_SECRET'] as const) {
  test(`开发命令因 ${key} 无效退出，不残留监听进程`, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'backend-dev-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const file = join(dir, 'dev.env')
    const config = {
      ...databaseEnv,
      BACKEND_BASE_URL: 'http://127.0.0.1:4111',
      BACKEND_ORIGINS: 'http://localhost:3000',
      BACKEND_REGISTRATION_OPEN: 'false',
      BACKEND_SECRET: randomBytes(32).toString('hex'),
      BACKEND_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    }
    config[key] = key === 'BACKEND_BASE_URL' ? 'http://127.0.0.1' : ''
    await writeFile(
      file,
      Object.entries(config)
        .map(([k, v]) => k + '=' + v)
        .join('\n'),
      { mode: 0o600 },
    )
    const env = { ...process.env, DEV_ENV_FILE: file } as NodeJS.ProcessEnv
    for (const key of Object.keys(config)) delete env[key]
    const child = spawn('pnpm', ['-w', 'dev:backend'], {
      env,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    for (const stream of [child.stdout, child.stderr])
      stream.on('data', data => {
        output += data
      })
    const timer = setTimeout(() => {
      if (child.pid) process.kill(-child.pid, 'SIGKILL')
    }, 12000)
    try {
      const [code, signal] = await once(child, 'close')
      assert.equal(signal, null, '开发命令超时未退出')
      assert.equal(code, 1)
      assert.ok(output.includes(key))
      assert.ok(!output.includes(config.BACKEND_ENCRYPTION_KEY))
    } finally {
      clearTimeout(timer)
    }
  })
}
