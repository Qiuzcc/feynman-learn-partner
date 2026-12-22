import { createHash } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  readlinkSync,
} from 'node:fs'
import { join } from 'node:path'

export const roles = ['agent', 'migrate', 'web']
export const pattern = /^\d{8}T\d{6}Z-[0-9a-f]{7,64}-\d+$/

// 按 .dockerignore 和 Dockerfile 的实际输入分组，不依赖 Git 暂存区或提交记录。
const groups = {
  common: [
    '.dockerignore',
    'package.json',
    'pnpm-workspace.yaml',
    'pnpm-lock.yaml',
    'tsconfig.base.json',
  ],
  contracts: ['packages/contracts/package.json', 'packages/contracts/src'],
  agent: [
    'apps/agent/src',
    'apps/agent/tsconfig.json',
    'apps/agent/scripts/build-backend.mjs',
  ],
  migrate: [
    'apps/agent/package.json',
    'docker/selfhost/agent.Dockerfile',
    'apps/agent/drizzle',
    'apps/agent/src/db/migration-url.ts',
  ],
  web: [
    'apps/web/package.json',
    'apps/web/src',
    'apps/web/public',
    'apps/web/index.html',
    'apps/web/tsconfig.json',
    'apps/web/vite.config.ts',
    'docker/selfhost/web.Dockerfile',
    'docker/selfhost/Caddyfile',
    'docker/selfhost/start-web.sh',
  ],
  config: [
    'compose.production.yaml',
    'compose.https.yaml',
    'docker/production/release.sh',
  ],
}
export function snapshot(root = '.') {
  const inputs = {}
  for (const [group, paths] of Object.entries(groups)) {
    const hash = createHash('sha256')
    function visit(path) {
      const full = join(root, path)
      const stat = lstatSync(full, { throwIfNoEntry: false })
      if (!stat) return
      if (stat.isDirectory()) {
        for (const name of readdirSync(full).sort()) {
          if (
            !/^(?:\.env.*|node_modules|dist|.*\.(?:pem|key|dump))$/.test(name)
          )
            visit(join(path, name))
        }
      } else {
        const bytes = stat.isSymbolicLink()
          ? Buffer.from(readlinkSync(full))
          : readFileSync(full)
        hash
          .update(JSON.stringify([path, stat.mode, bytes.length]))
          .update(bytes)
      }
    }
    for (const path of paths) visit(path)
    if (group === 'migrate' && existsSync(join(root, 'apps/agent'))) {
      for (const file of readdirSync(join(root, 'apps/agent')).sort())
        if (/^drizzle.*\.ts$/.test(file)) visit(join('apps/agent', file))
    }
    inputs[group] = hash.digest('hex')
  }
  return inputs
}

export function plan(mode, now, base) {
  if (!['auto', 'web', 'agent', 'all'].includes(mode))
    throw Error('发布范围应为 auto、web、agent 或 all')
  const manual = mode === 'web' || mode === 'agent'
  const changed = k => !base || now[k] !== base[k]
  const all = mode === 'all' || changed('common')
  const both = all || changed('contracts')
  const configure = changed('config')
  if (manual && (both || configure))
    throw Error(
      '缺少基准或共享输入已变更，请使用 publish 自动发布或 publish all',
    )
  const migrate = all || (mode !== 'web' && changed('migrate'))
  const agent =
    both || migrate || mode === 'agent' || (!manual && changed('agent'))
  const web = both || mode === 'web' || (!manual && changed('web'))
  const inputs = { ...now }
  // 手动只发一端时，另一端未发布的差异必须留给下次自动检测。
  if (!agent) inputs.agent = base.agent
  if (!web) inputs.web = base.web
  if (!migrate) inputs.migrate = base.migrate
  return {
    build: roles.filter(r => ({ agent, migrate, web })[r]),
    inputs,
    configure,
  }
}
