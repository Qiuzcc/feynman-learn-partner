import { register } from 'node:module'

let available: boolean | undefined

// The SDK's asynchronous loader must run before the ESM imports of ai and Mastra.
export function registerAiHooks(): boolean {
  if (available !== undefined) return available
  try {
    register('@loongsuite/cms_node_sdk/import-hooks', import.meta.url, {
      // Limit startup overhead by wrapping only the enabled ESM integrations.
      data: {
        include: [
          'ai',
          '@mastra/core',
          '@mastra/core/mastra',
          'pino',
          'winston',
          'bunyan',
        ],
      },
    })
    available = true
  } catch {
    available = false
    console.warn('APM_AI_HOOK_INIT_FAILED')
  }
  return available
}
