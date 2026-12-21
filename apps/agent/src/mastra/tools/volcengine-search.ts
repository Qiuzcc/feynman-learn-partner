import {
  webSearchInputSchema,
  webFetchInputSchema,
  SearchError,
  searchRequest,
  objectValue,
  normalizeResults,
  stringValue,
  isPublicUrl,
  type SearchClient,
} from './search-client'

export function createVolcengineSearchClient({
  apiKey,
  fetchImpl = fetch,
}: {
  apiKey: string
  fetchImpl?: typeof fetch
}): SearchClient {
  async function request(
    path: 'web_search' | 'fetch',
    body: unknown,
    signal?: AbortSignal,
  ) {
    const value = objectValue(
      await searchRequest(
        fetchImpl,
        'https://open.feedcoopapi.com/search_api/' + path,
        {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        },
        signal,
      ),
    )
    const error = objectValue(value.ResponseMetadata).Error
    if (error) {
      const code = String(objectValue(error).Code)
      throw new SearchError(
        /AccessDenied|Forbidden|Permission/i.test(code)
          ? 'permission'
          : /Auth|ApiKey/i.test(code)
            ? 'authentication'
            : /Limit|Throttl/i.test(code)
              ? 'rate_limit'
              : 'unavailable',
      )
    }
    return objectValue(value.Result)
  }
  return {
    async search(input, signal) {
      const { query, count } = webSearchInputSchema.parse(input)
      const result = await request(
        'web_search',
        { Query: query, SearchType: 'web', Count: count, NeedContent: false },
        signal,
      )
      return normalizeResults(
        result.WebResults ?? (result.ResultCount === 0 ? [] : undefined),
        count,
      )
    },
    async fetchPage(input, signal) {
      const { url } = webFetchInputSchema.parse(input)
      if (!isPublicUrl(url)) throw new SearchError('format')
      const data = objectValue(
        (await request('fetch', { Url: url }, signal)).Data,
      )
      if (
        typeof data.StatusCode !== 'number' ||
        data.StatusCode < 200 ||
        data.StatusCode >= 300
      )
        throw new SearchError('unavailable')
      const content = stringValue(data.ContentText)
      if (!content) throw new SearchError('format')
      return { title: stringValue(data.Title, url), content }
    },
  }
}
