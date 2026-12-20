import { spawn } from 'node:child_process'
import { watch } from 'node:fs'
import { once } from 'node:events'

// node --watch 会吞掉启动失败。只在源码变动时重启，其他退出交给上层 concurrently。
let child
let timer
let restarting = false
let stopping = false
const watchers = [
  'src',
  '../../packages/contracts/src',
  'dev/backend.ts',
  'dev/api-docs.ts',
].map(path =>
  watch(path, { recursive: true }, () => {
    if (stopping || restarting) return
    clearTimeout(timer)
    timer = setTimeout(() => {
      restarting = true
      child.kill('SIGTERM')
    }, 150)
  }),
)

function stop() {
  stopping = true
  clearTimeout(timer)
  for (const watcher of watchers) watcher.close()
  child?.kill('SIGTERM')
}
process.once('SIGTERM', stop)
process.once('SIGINT', stop)

try {
  do {
    restarting = false
    child = spawn(process.execPath, ['--import', 'tsx', 'dev/backend.ts'], {
      stdio: 'inherit',
    })
    const [code] = await once(child, 'exit')
    clearTimeout(timer)
    if (!stopping && !restarting) process.exitCode = code ?? 1
  } while (!stopping && restarting)
} finally {
  stop()
}
