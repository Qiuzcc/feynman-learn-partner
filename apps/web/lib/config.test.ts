import { afterEach, describe, expect, it, vi } from 'vitest'

async function loadConfig() {
  vi.resetModules()
  return import('./config')
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('config', () => {
  it('prefers the runtime injected desktop URL', async () => {
    vi.stubGlobal('__DESKTOP_CONFIG__', { mastraUrl: 'http://127.0.0.1:14111' })
    const { MASTRA_URL, CHAT_ENDPOINT } = await loadConfig()
    expect(MASTRA_URL).toBe('http://127.0.0.1:14111')
    expect(CHAT_ENDPOINT).toBe('http://127.0.0.1:14111/chat/personalAssistant')
  })

  it('falls back to NEXT_PUBLIC_MASTRA_URL when nothing is injected', async () => {
    vi.stubEnv('NEXT_PUBLIC_MASTRA_URL', 'https://agent.example.com')
    const { MASTRA_URL } = await loadConfig()
    expect(MASTRA_URL).toBe('https://agent.example.com')
  })

  it('falls back to localhost when nothing is configured', async () => {
    const { MASTRA_URL } = await loadConfig()
    expect(MASTRA_URL).toBe('http://localhost:4111')
  })

  it('ignores a blank injected URL', async () => {
    vi.stubGlobal('__DESKTOP_CONFIG__', { mastraUrl: '   ' })
    vi.stubEnv('NEXT_PUBLIC_MASTRA_URL', 'https://agent.example.com')
    const { MASTRA_URL } = await loadConfig()
    expect(MASTRA_URL).toBe('https://agent.example.com')
  })

  it('reads the desktop flag from the build-time env', async () => {
    vi.stubEnv('NEXT_PUBLIC_DESKTOP_BUILD', '1')
    const { IS_DESKTOP } = await loadConfig()
    expect(IS_DESKTOP).toBe(true)
  })

  it('treats the web build as non-desktop', async () => {
    const { IS_DESKTOP } = await loadConfig()
    expect(IS_DESKTOP).toBe(false)
  })
})
