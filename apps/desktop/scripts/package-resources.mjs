import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const desktopRoot = fileURLToPath(new URL('..', import.meta.url))
const repoRoot = join(desktopRoot, '..', '..')
const resourcesDir = join(desktopRoot, 'resources')
const webOut = join(repoRoot, 'apps', 'web', 'out')
const agentOutput = join(repoRoot, 'apps', 'agent', '.mastra', 'output')
const agentTarget = join(resourcesDir, 'agent')

rmSync(resourcesDir, { recursive: true, force: true })
mkdirSync(resourcesDir, { recursive: true })

console.log('[package] building web static export')
execFileSync('pnpm', ['--filter', 'web', 'build:desktop'], {
  cwd: repoRoot,
  stdio: 'inherit',
})
cpSync(webOut, join(resourcesDir, 'web'), { recursive: true })

console.log('[package] building agent server')
execFileSync('pnpm', ['--filter', 'agent', 'build'], {
  cwd: repoRoot,
  stdio: 'inherit',
})

// `mastra build` installs the agent's production dependencies into
// `.mastra/output/node_modules`, so the output directory is self-contained.
console.log('[package] copying agent runtime')
mkdirSync(agentTarget, { recursive: true })
cpSync(agentOutput, join(agentTarget, 'server'), { recursive: true })

console.log('[package] resources ready')
