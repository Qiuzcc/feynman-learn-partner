declare global {
  interface Window {
    __DESKTOP_CONFIG__?: { mastraUrl?: string }
  }
}

const injected =
  typeof window !== 'undefined'
    ? window.__DESKTOP_CONFIG__?.mastraUrl
    : undefined

export const MASTRA_URL =
  injected !== undefined && injected.trim() !== ''
    ? injected
    : (process.env.NEXT_PUBLIC_MASTRA_URL ?? 'http://localhost:4111')

export const CHAT_ENDPOINT = `${MASTRA_URL.replace(/\/$/, '')}/chat/personalAssistant`
