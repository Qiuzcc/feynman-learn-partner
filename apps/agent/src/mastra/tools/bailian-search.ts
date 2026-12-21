import { z } from 'zod'
import { workspace } from '../../schemas/settings'
import {
  SearchError,
  webSearchInputSchema,
  webFetchInputSchema,
  isPublicUrl,
  searchRequest,
  objectValue,
  stringValue,
  normalizeResults,
  type SearchClient,
} from './search-client'
const descriptor = z.object({
  name: z.string().min(1),
  inputSchema: z.object({
    properties: z.record(z.string(), z.unknown()),
    required: z.array(z.string()).nullish(),
  }),
})
function decode(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}
export function createBailianSearchClient({
  workspaceId,
  apiKey,
  fetchImpl = fetch,
}: {
  workspaceId: string
  apiKey: string
  fetchImpl?: typeof fetch
}): SearchClient {
  const prefix = `https://${workspace.parse(workspaceId)}.cn-beijing.maas.aliyuncs.com/api/v1/mcp/servers/`
  async function request(path: string, signal?: AbortSignal, body?: unknown) {
    const result = objectValue(
      await searchRequest(
        fetchImpl,
        prefix + path,
        {
          headers: {
            Authorization: 'Bearer ' + apiKey,
            'Content-Type': 'application/json',
          },
          ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
        },
        signal,
      ),
    )
    if (result.success !== true || objectValue(result.data).isError) {
      const code = String(result.error_code)
      throw new SearchError(
        /Unauthorized|InvalidApiKey/i.test(code)
          ? 'authentication'
          : /AccessDenied|Forbidden|Permission/i.test(code)
            ? 'permission'
            : /Throttl|Limit/i.test(code)
              ? 'rate_limit'
              : 'unavailable',
      )
    }
    return result.data
  }
  async function call(
    service: 'WebSearch' | 'WebFetch',
    value: string,
    signal?: AbortSignal,
    count?: number,
  ) {
    const path = service + '/tools'
    const list = z.array(descriptor).safeParse(await request(path, signal))
    if (!list.success) throw new SearchError('format')
    const tool =
      list.data.find(
        t =>
          t.name.replace(/[_-]/g, '').toLowerCase() === service.toLowerCase(),
      ) ?? (list.data.length === 1 ? list.data[0] : undefined)
    if (!tool) throw new SearchError('unavailable')
    const props = tool.inputSchema.properties
    const key = (
      service === 'WebSearch'
        ? ['query', 'search_query', 'keywords', 'q']
        : ['url', 'urls', 'uri']
    ).find(k => k in props)
    if (!key) throw new SearchError('format')
    const params: Record<string, unknown> = {
      [key]: objectValue(props[key]).type === 'array' ? [value] : value,
    }
    const size = ['count', 'num_results', 'max_results', 'top_k'].find(
      k => k in props,
    )
    if (count && size) params[size] = count
    if (tool.inputSchema.required?.some(k => !(k in params)))
      throw new SearchError('format')
    const data = objectValue(
      await request(path + '/call', signal, {
        tool_name: tool.name,
        tool_params: params,
      }),
    )
    const texts = Array.isArray(data.content)
      ? data.content.map(v => stringValue(objectValue(v).text)).filter(Boolean)
      : []
    if (!texts.length) throw new SearchError('format')
    return texts.map(decode)
  }
  return {
    async search(input, signal) {
      const { query, count } = webSearchInputSchema.parse(input)
      const blocks = await call('WebSearch', query, signal, count)
      const rows = blocks.flatMap(block => {
        if (Array.isArray(block)) return block
        const obj = objectValue(block)
        const list =
          obj.results ??
          obj.search_results ??
          obj.pages ??
          objectValue(obj.data).results ??
          obj.data
        if (Array.isArray(list)) return list
        if (typeof block === 'string')
          return Array.from(
            block.matchAll(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g),
            m => ({ title: m[1], url: m[2] }),
          )
        return [obj]
      })
      if (!rows.length && typeof blocks[0] === 'string')
        throw new SearchError('format')
      return normalizeResults(rows, count)
    },
    async fetchPage(input, signal) {
      const { url } = webFetchInputSchema.parse(input)
      if (!isPublicUrl(url)) throw new SearchError('format')
      const blocks = await call('WebFetch', url, signal)
      const item = objectValue(blocks[0])
      const data = objectValue(item.data)
      const content = stringValue(
        item.content,
        item.markdown,
        item.text,
        data.content,
        data.markdown,
        blocks.filter(x => typeof x === 'string').join('\n'),
      )
      if (!content) throw new SearchError('format')
      return { title: stringValue(item.title, data.title, url), content }
    },
  }
}
