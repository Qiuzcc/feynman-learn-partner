import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

test('首账户拒绝管道和命令行口令', () => {
  for (const args of [[], ['synthetic-password']]) {
    const result = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'src/backend/first-user.ts', ...args],
      {
        encoding: 'utf8',
        input: 'synthetic-password\n',
        env: { BACKEND_REGISTRATION_OPEN: 'false' },
      },
    )
    assert.equal(result.status, 1)
    assert.match(result.stderr, /TTY/)
    assert.doesNotMatch(result.stderr + result.stdout, /synthetic-password/)
  }
})
