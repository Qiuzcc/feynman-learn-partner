import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { docker, root, settings, setup, withProject } from './fixture.mjs'

function volume(project) {
  return docker(
    'inspect',
    '--format',
    '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}',
    project.compose('ps', '-q', 'postgres'),
  )
}

function sql(project, statement) {
  return project.compose(
    'exec',
    '-T',
    'postgres',
    'psql',
    '-At',
    '-v',
    'ON_ERROR_STOP=1',
    '-U',
    'feynman_app',
    '-d',
    'feynman_app',
    '-c',
    statement,
  )
}

const readMarker = project =>
  sql(project, 'SELECT value FROM public.environment_marker')

async function checkWeb(host) {
  const address = host.compose('port', 'web', '8080')
  const response = await fetch('http://' + address + '/auth/get-session', {
    signal: AbortSignal.timeout(5000),
  })
  assert.equal(response.status, 200)
  assert.equal(await response.json(), null)
}

test('开发数据库和自托管独立启停，重建保留各自的数据卷', t =>
  withProject(t, dev =>
    withProject(t, async host => {
      const override = join(dev.dir, 'ports.yaml')
      writeFileSync(
        override,
        'services:\n  postgres:\n    ports: !override ["127.0.0.1::5432"]\n',
      )
      dev.files.push(join(root, 'compose.db.yaml'), override)
      const { POSTGRES_PASSWORD, APP_DB_PASSWORD, OBSERVABILITY_DB_PASSWORD } =
        settings()
      Object.assign(dev.env, {
        POSTGRES_PASSWORD,
        APP_DB_PASSWORD,
        OBSERVABILITY_DB_PASSWORD,
      })
      setup(host, settings())
      const up = project => project.compose('up', '-d', '--build', '--wait')
      up(dev)
      up(host)
      const devVolume = volume(dev)
      const hostVolume = volume(host)
      assert.equal(devVolume, dev.name + '_pgdata')
      assert.equal(hostVolume, host.name + '_pgdata')
      assert.notEqual(devVolume, hostVolume)
      sql(
        dev,
        "CREATE TABLE public.environment_marker AS SELECT 'dev' AS value",
      )
      sql(
        host,
        "CREATE TABLE public.environment_marker AS SELECT 'selfhost' AS value",
      )
      assert.equal(readMarker(dev), 'dev')
      assert.equal(readMarker(host), 'selfhost')
      dev.compose('down')
      await checkWeb(host)
      assert.equal(readMarker(host), 'selfhost')
      up(dev)
      host.compose('down')
      assert.equal(volume(dev), devVolume)
      assert.equal(readMarker(dev), 'dev')
      up(host)
      await checkWeb(host)
      assert.equal(volume(host), hostVolume)
      assert.equal(readMarker(host), 'selfhost')
    }),
  ))
