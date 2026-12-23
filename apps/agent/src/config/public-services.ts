import { workspace } from '../schemas/settings'
import { PROVIDER_PRESETS } from '../services/settings/provider-presets'
import { modelBaseUrl } from '../services/settings/ai-service-model-presets'
import { speechConfig } from '../services/settings/speech'

export type Service = import('@feynman-learn-partner/contracts').PublicService
export type PublicServices = ReturnType<typeof readPublicServices>

export function readPublicServices(env: NodeJS.ProcessEnv) {
  const diagnostics: string[] = []
  function parse<T>(
    service: Service,
    user: number,
    global: number,
    resolve: (
      provider: string,
      key: string,
      ws: string | undefined,
    ) => T | null,
  ) {
    const prefix = 'BACKEND_PUBLIC_' + service.toUpperCase() + '_'
    const get = (k: string) => env[prefix + k]?.trim() ?? ''
    const limit = (scope: string, fallback: number) => {
      const key =
        scope + '_DAILY_' + (service === 'speech' ? 'SECONDS' : 'CALLS')
      const value = get(key)
      if (!value) return fallback
      if (
        /^\d+$/.test(value) &&
        Number(value) > 0 &&
        Number(value) <= 2147483647
      )
        return Number(value)
      diagnostics.push(prefix + key + ' disabled or invalid')
      return 0
    }
    const limits = {
      user: limit('USER', user),
      global: limit('GLOBAL', global),
    }
    const provider = get('PROVIDER'),
      key = get('API_KEY')
    const ws =
      provider === 'bailian'
        ? workspace.safeParse(get('WORKSPACE_ID')).data
        : undefined
    const config =
      limits.user &&
      limits.global &&
      key &&
      key.length <= 4096 &&
      !/[\r\n]/.test(key) &&
      (provider !== 'bailian' || ws)
        ? resolve(provider, key, ws)
        : null
    if (!config && (provider || key || get('WORKSPACE_ID') || get('ID')))
      diagnostics.push(prefix + '* incomplete or unsupported')
    return { limits, config }
  }
  const model = parse('model', 30, 1000, (provider, apiKey, ws) => {
    const preset = PROVIDER_PRESETS.find(p => p.id === provider && p.enabled)
    const entry = preset?.models.find(
      m => m.id === env.BACKEND_PUBLIC_MODEL_ID?.trim(),
    )
    if (!preset || !entry?.contextWindow || entry.tools === false) return null
    const baseUrl =
      provider === 'bailian' || provider === 'volcengine'
        ? modelBaseUrl(provider, ws)
        : preset.baseUrl
    return {
      provider,
      providerName: preset.displayName,
      baseUrl,
      apiKey,
      entry,
      contextWindow: entry.contextWindow,
    }
  })
  const search = parse('search', 5, 200, (provider, apiKey, workspaceId) => {
    if (
      provider !== 'bailian' &&
      provider !== 'volcengine' &&
      provider !== 'deepseek'
    )
      return null
    return {
      provider: provider as 'bailian' | 'volcengine' | 'deepseek',
      apiKey,
      workspaceId,
    }
  })
  const speech = parse('speech', 600, 18000, (provider, key, ws) =>
    provider === 'volcengine' || provider === 'bailian'
      ? speechConfig(provider, key, ws)
      : null,
  )
  return {
    model: model.config,
    search: search.config,
    speech: speech.config,
    limits: {
      model: model.limits,
      search: search.limits,
      speech: speech.limits,
    },
    trustedCaddy: env.BACKEND_TRUSTED_PROXY === 'caddy',
    diagnostics,
  }
}
