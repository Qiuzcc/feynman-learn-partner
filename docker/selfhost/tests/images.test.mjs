import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { root } from './fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { docker, withProject } from './fixture.mjs'
test('生产镜像包含入口与依赖，迁移拒绝非业务库', t =>
  withProject(t, ({ name }) => {
    for (const target of ['runtime', 'migrate']) {
      const tag = name + ':' + target
      docker(
        'build',
        '-f',
        'docker/selfhost/agent.Dockerfile',
        '--target',
        target,
        '-t',
        tag,
        '.',
      )
      t.after(() => docker('image', 'rm', tag))
      const run = (...args) => docker('run', '--rm', tag, ...args)
      if (target === 'runtime') {
        run(
          'node',
          '-e',
          `if(process.getuid()===0)process.exit(1);for(const p of ['pg','@mastra/core','better-auth'])require.resolve(p)`,
        )
        run(
          'sh',
          '-ec',
          'test -f dist/backend.mjs && test ! -e dist/first-user.mjs && test ! -e .env && test ! -d node_modules/electron',
        )
        assert.throws(() => run(), /BACKEND_BASE_URL/)
      } else {
        assert.throws(() => run(), /DATABASE_URL/)
        assert.throws(
          () =>
            docker(
              'run',
              '--rm',
              '-e',
              'DATABASE_URL=postgresql://postgres/feynman_observability',
              tag,
            ),
          /feynman_app/,
        )
      }
    }
  }))

test('构建上下文排除本地配置和持久数据', t =>
  withProject(t, ({ name, dir }) => {
    for (const p of [
      '.env',
      '.env.local',
      '.env.selfhost',
      'apps/web/.env.production',
      'apps/home/src/.env.local',
      'apps/home/src/private.pem',
      'apps/home/CAPTURES.md',
      'apps/home/dist/index.html',
      'data/backup',
      'logs/agent',
      'apps/web/src/private.pem',
      'apps/agent/node_modules/foo',
    ]) {
      mkdirSync(dirname(join(dir, p)), { recursive: true })
      writeFileSync(join(dir, p), name)
    }
    copyFileSync(join(root, '.dockerignore'), join(dir, '.dockerignore'))
    writeFileSync(join(dir, 'package.json'), '{}')
    writeFileSync(
      join(dir, 'Dockerfile'),
      'FROM node:24-bookworm-slim\nCOPY . /context\nRUN test "$(find /context -type f)" = /context/package.json\n',
    )
    docker('build', '-t', name, dir)
    t.after(() => docker('image', 'rm', name))
    assert.ok(!docker('history', '--no-trunc', name).includes(name))
  }))
