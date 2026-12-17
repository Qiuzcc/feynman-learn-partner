import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { withProject, settings, setup } from './fixture.mjs'
test('失败迁移阻止启动，修正后保卷启动，观测故障不阻断业务', t =>
  withProject(t, async p => {
    const { files, compose, config, dir } = p
    const values = settings()
    setup(p, values)
    const fail = join(dir, 'fail.json')
    writeFileSync(
      fail,
      JSON.stringify({
        services: { migrate: { command: ['node', '-e', 'process.exit(42)'] } },
      }),
    )
    files.push(fail)
    assert.throws(() => compose('up', '--build', '-d', '--wait'), /42/)
    assert.equal(compose('ps', '-q', 'web', 'agent'), '')
    files.pop()
    compose('up', '-d', '--wait')
    const session = async () => {
      const url = 'http://' + compose('port', 'web', '8080')
      const res = await fetch(url + '/auth/get-session')
      assert.equal(res.status, 200)
      assert.equal(await res.json(), null)
    }
    await session()
    const auth = (action, email) =>
      fetch(
        'http://' +
          compose('port', 'web', '8080') +
          '/auth/' +
          action +
          '/email',
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'http://127.0.0.1:8080',
          },
          body: JSON.stringify({
            email,
            name: 'Test',
            password: 'Only-Synthetic-Password',
          }),
        },
      )
    assert.equal((await auth('sign-up', 'first@example.com')).status, 200)
    appendFileSync(config, 'BACKEND_REGISTRATION_OPEN=false\n')
    compose('up', '-d', '--wait')
    const denied = await auth('sign-up', 'second@example.com')
    assert.equal((await denied.json()).code, 'EMAIL_PASSWORD_SIGN_UP_DISABLED')
    assert.equal((await auth('sign-in', 'first@example.com')).status, 200)
    for (const address of [
      'https://foo/bar',
      'https://a b.test',
      'https://bad\nlearn.example',
    ]) {
      assert.throws(() =>
        compose(
          'exec',
          '-T',
          '-e',
          'SITE_ADDRESS=' + address,
          'web',
          'sh',
          '/start-web.sh',
        ),
      )
    }
    compose(
      'exec',
      '-T',
      'postgres',
      'psql',
      '-U',
      'postgres',
      '-c',
      'ALTER ROLE feynman_observability NOLOGIN',
    )
    appendFileSync(config, 'BACKEND_OBSERVABILITY_ENABLED=true\n')
    compose('up', '-d', '--wait')
    await session()
    compose(
      'exec',
      '-T',
      'postgres',
      'psql',
      '-U',
      'postgres',
      '-c',
      'ALTER ROLE feynman_observability LOGIN',
    )
    compose('up', '-d', '--wait')
    await session()
    const logs = compose('logs', '--no-color')
    for (const [key, value] of Object.entries(values))
      if (key !== 'SELFHOST_MODE') assert.ok(!logs.includes(value))
  }))
