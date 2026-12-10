import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export function loadPrompt(name: string): string {
  const candidates = [
    // 源码直跑 / vitest：md 与本模块同目录
    fileURLToPath(new URL(`./${name}.md`, import.meta.url)),
    // 打包产物：bundle 根旁的 prompts/（build 脚本拷贝）
    fileURLToPath(new URL(`./prompts/${name}.md`, import.meta.url)),
    // mastra dev：cwd 为 apps/agent
    resolve(process.cwd(), 'src/mastra/prompts', `${name}.md`),
  ]

  for (const path of candidates) {
    try {
      return readFileSync(path, 'utf-8').trimEnd()
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }

  throw new Error(
    `Prompt "${name}" not found. Tried:\n${candidates.map(path => `- ${path}`).join('\n')}`,
  )
}