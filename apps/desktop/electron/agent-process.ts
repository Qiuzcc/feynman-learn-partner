import { spawn, type ChildProcess } from 'node:child_process'
import { appendFileSync, mkdirSync } from 'node:fs'
import { connect } from 'node:net'
import { dirname } from 'node:path'

const POLL_INTERVAL_MS = 100
const STOP_GRACE_MS = 3000

export type StoppableChild = {
  kill: (signal?: NodeJS.Signals) => unknown
  once: (event: 'exit' | 'close', listener: () => void) => unknown
  exitCode?: number | null
}

export function waitForPort(port: number, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs

  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = connect(port, '127.0.0.1')
      socket.once('connect', () => {
        socket.destroy()
        resolve()
      })
      socket.once('error', () => {
        socket.destroy()
        if (Date.now() >= deadline) {
          reject(
            new Error(
              `Agent server did not start on port ${port} within ${timeoutMs}ms`,
            ),
          )
          return
        }
        setTimeout(attempt, POLL_INTERVAL_MS)
      })
    }
    attempt()
  })
}

export function stopAgent(
  child: StoppableChild,
  graceMs: number,
): Promise<void> {
  if (typeof child.exitCode === 'number') return Promise.resolve()

  return new Promise<void>(resolve => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve()
    }

    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      finish()
    }, graceMs)

    child.once('exit', finish)
    child.once('close', finish)
    child.kill('SIGTERM')
  })
}

export type AgentChild = {
  child: ChildProcess
  stop: () => Promise<void>
}

// A stale listener from a replaced agent (service restart) or a child we are
// already tearing down must not raise a crash dialog.
export function shouldReportExit(input: {
  quitting: boolean
  current: AgentChild | null
  handle: AgentChild
}): boolean {
  return !input.quitting && input.current === input.handle
}

export type StartAgentOptions = {
  execPath: string
  entry: string
  cwd: string
  env: Record<string, string>
  logPath: string
}

export function startAgent(options: StartAgentOptions): AgentChild {
  mkdirSync(dirname(options.logPath), { recursive: true })

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...options.env,
    ELECTRON_RUN_AS_NODE: '1',
  }

  const child = spawn(options.execPath, [options.entry], {
    cwd: options.cwd,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  const log = (chunk: Buffer) => appendFileSync(options.logPath, chunk)
  child.stdout?.on('data', log)
  child.stderr?.on('data', log)

  return { child, stop: () => stopAgent(child, STOP_GRACE_MS) }
}
