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

// 构建期常量：桌面构建会在窗口左上角叠加 macOS 红绿灯，列头需要让位。
export const IS_DESKTOP = process.env.NEXT_PUBLIC_DESKTOP_BUILD === '1'
