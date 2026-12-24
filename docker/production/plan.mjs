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
    'scripts/private-maps.mjs',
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
    'scripts/private-maps.mjs',
    'apps/home/package.json',
    'apps/home/src',
    'apps/home/index.html',
    'apps/home/tsconfig.json',
    'apps/home/vite.config.ts',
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
  const all = mode === 'all'
  if (!all && Object.keys(groups).some(k => !base?.[k]))
    throw Error('缺少完整发布基准，请恢复基准归档或执行 pnpm run deploy all。')
  if (!all && now.common !== base.common)
    throw Error(
      '公共构建输入已变更，请确认迁移和重启范围后执行 pnpm run deploy all。',
    )
  const manual = mode === 'web' || mode === 'agent'
  const changed = k => !base || now[k] !== base[k]
  const both = all || changed('contracts')
  const configure = changed('config')
  if (manual && (both || configure))
    throw Error(
      '共享契约或发布配置已变更，无法只发布一端，请使用 pnpm run deploy 自动判断范围。',
    )
  const migrate = all || (mode !== 'web' && changed('migrate'))
  const agent =
    both || migrate || mode === 'agent' || (!manual && changed('agent'))
  const web = both || mode === 'web' || (!manual && changed('web'))
  // 多组独立变更也可能合并为全量，不能仅检查 common。
  if (!all && web && migrate)
    throw Error(
      '本次变更需要同时构建 Web、Agent 和迁移镜像，请确认后执行 pnpm run deploy all。',
    )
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
