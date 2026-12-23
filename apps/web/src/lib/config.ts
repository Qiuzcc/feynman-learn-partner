import { resolveServiceOrigin } from './workspace'

export { resolveServiceOrigin }

export const IS_DESKTOP = import.meta.env.VITE_DESKTOP_BUILD === '1'
export const MASTRA_URL = resolveServiceOrigin(
  import.meta.env.VITE_BACKEND_BASE_URL,
  IS_DESKTOP,
  window.location.origin,
)
export const CHAT_ENDPOINT = `${MASTRA_URL}/chat/personalAssistant`
export const clientRelease: string =
  import.meta.env.VITE_CLIENT_RELEASE ?? 'unknown'
