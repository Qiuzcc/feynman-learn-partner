import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

// vitest 的 root 就是 apps/web，index.html 在其根下。
const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8')
// 首帧前执行的内联主题脚本（不是 type="module" 的那个入口）。
// 字符串来自仓库自己提交的 index.html，不含任何外部输入。
const inlineScript = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? ''

function runThemeInit(
  stored: string | null,
  prefersDark: boolean,
  storedFontSize: string | null = null,
) {
  document.documentElement.className = 'font-sans'
  document.documentElement.style.colorScheme = ''
  delete document.documentElement.dataset.fontSize
  if (stored === null) localStorage.removeItem('mastra-demo.theme')
  else localStorage.setItem('mastra-demo.theme', stored)
  if (storedFontSize === null)
    localStorage.removeItem('mastra-demo.font-size')
  else localStorage.setItem('mastra-demo.font-size', storedFontSize)
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: prefersDark && query.includes('dark'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  new Function(inlineScript)()
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  delete document.documentElement.dataset.fontSize
})

describe('首帧主题预初始化', () => {
  it('存储为 dark 时在挂载前就加上 dark class', () => {
    runThemeInit('dark', false)

    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(document.documentElement.style.colorScheme).toBe('dark')
  })

  it('存储为 system 且系统偏暗时加上 dark class', () => {
    runThemeInit('system', true)

    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })

  it('存储为 system 且系统偏亮时不加 dark class', () => {
    runThemeInit('system', false)

    expect(document.documentElement.classList.contains('dark')).toBe(false)
    expect(document.documentElement.style.colorScheme).toBe('light')
  })

  it('没有存储值时按 system 解析', () => {
    runThemeInit(null, true)

    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })
})

describe('首帧字号预初始化', () => {
  it.each(['small', 'standard', 'large'] as const)(
    '存储为 %s 时在挂载前写入根属性',
    fontSize => {
      runThemeInit('system', false, fontSize)

      expect(document.documentElement.dataset.fontSize).toBe(fontSize)
    },
  )

  it('没有存储值时使用 standard', () => {
    runThemeInit('system', false)

    expect(document.documentElement.dataset.fontSize).toBe('standard')
  })

  it('非法存储值使用 standard', () => {
    runThemeInit('system', false, 'invalid')

    expect(document.documentElement.dataset.fontSize).toBe('standard')
  })

  it('存储不可用时不影响首帧初始化', () => {
    document.documentElement.className = 'font-sans'
    document.documentElement.style.colorScheme = ''
    delete document.documentElement.dataset.fontSize
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage unavailable')
    })
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))

    expect(() => new Function(inlineScript)()).not.toThrow()
    expect(document.documentElement.dataset.fontSize).toBe('standard')
    expect(document.documentElement.style.colorScheme).toBe('light')
  })
})
