import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('../../../', import.meta.url))
export const docker = (...args) =>
  execFileSync('docker', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  }).trim()
export function withProject(t, callback) {
  const name = 'phase8-' + randomBytes(8).toString('hex')
  const resources = () =>
    ['container', 'network', 'volume'].flatMap(kind => {
      const args = kind === 'container' ? ['ps', '-a'] : [kind, 'ls']
      return docker(
        ...args,
        '-q',
        '--filter',
        'label=com.docker.compose.project=' + name,
      )
        .split('\n')
        .filter(Boolean)
        .map(id => [kind, id])
    })
  if (
    resources().length ||
    docker('volume', 'ls', '-q')
      .split('\n')
      .some(v => v.startsWith(name + '_'))
  )
    throw Error('Occupied test project')
  const dir = mkdtempSync(join(tmpdir(), name))
  const env = { ...process.env }
  for (const key of Object.keys(env))
    if (
      /^(COMPOSE_|SELFHOST_|BACKEND_|VITE_|POSTGRES_|DATABASE_|OBSERVABILITY_|APP_DB_)/.test(
        key,
      )
    )
      delete env[key]
  const config = join(dir, 'env')
  writeFileSync(config, '', { mode: 0o600 })
  const files = []
  const compose = (...args) =>
    execFileSync(
      'docker',
      [
        'compose',
        '-p',
        name,
        '--env-file',
        config,
        ...files.flatMap(f => ['-f', f]),
        ...args,
      ],
      { cwd: root, env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
    ).trim()
  t.after(() => {
    try {
      for (const [kind, id] of resources()) {
        const attr = kind === 'container' ? '.Config.Labels' : '.Labels'
        if (
          docker(
            kind,
            'inspect',
            '--format',
            '{{index ' + attr + ' "com.docker.compose.project"}}',
            id,
          ) !== name
        )
          throw Error('Unexpected test resource owner')
      }
      if (files.length)
        compose('down', '--volumes', '--remove-orphans', '--rmi', 'local')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
  return callback({ name, dir, config, files, compose, env })
}

export function settings(extra = {}) {
  const password = () => randomBytes(24).toString('hex')
  return {
    SELFHOST_MODE: '1',
    POSTGRES_PASSWORD: password(),
    APP_DB_PASSWORD: password(),
    OBSERVABILITY_DB_PASSWORD: password(),
    BACKEND_SECRET: randomBytes(32).toString('hex'),
    BACKEND_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    ...extra,
  }
}
export function setup(project, values, port = '') {
  const { files, config, dir } = project
  writeFileSync(
    config,
    Object.entries(values)
      .map(([k, v]) => k + '=' + v)
      .join('\n') + '\n',
  )
  const override = join(dir, 'ports.yaml')
  writeFileSync(
    override,
    'services:\n  web:\n    ports: !override ["127.0.0.1:' + port + ':8080"]\n',
  )
  files.push(join(root, 'compose.yaml'), override)
}
