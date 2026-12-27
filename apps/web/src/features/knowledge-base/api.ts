import type {
  ImportMarkdownInput,
  KnowledgeDocumentListOptions,
} from '@/lib/http/rpc-types'
import type { Scope } from '@/lib/workspace'
import { workspaceClient, readEmpty, readJson } from '@/lib/http/rpc'
export function knowledgeApi(scope: Scope) {
  const api = (fetchImpl?: typeof fetch) =>
    workspaceClient(scope, fetchImpl)['knowledge-docs']
  const param = (id: string) => ({ id: encodeURIComponent(id) })
  return {
    async importMarkdown(input: ImportMarkdownInput, f?: typeof fetch) {
      return (
        await readJson(await api(f).import.$post({ json: input }), scope.signal)
      ).document
    },
    async listKnowledgeDocuments(
      { tab, query, sort }: KnowledgeDocumentListOptions,
      f?: typeof fetch,
    ) {
      return (
        await readJson(
          await api(f).$get({
            query: { ...(tab !== 'recent' ? { tab } : {}), q: query, sort },
          }),
          scope.signal,
        )
      ).documents
    },
    async visitKnowledgeDocument(id: string, f?: typeof fetch) {
      return (
        await readJson(
          await api(f)[':id'].visit.$post({ param: param(id) }),
          scope.signal,
        )
      ).document
    },
    async renameKnowledgeDocument(id: string, title: string, f?: typeof fetch) {
      return (
        await readJson(
          await api(f)[':id'].$patch({ param: param(id), json: { title } }),
          scope.signal,
        )
      ).document
    },
    async updateKnowledgeDocument(
      id: string,
      content: string,
      f?: typeof fetch,
    ) {
      return (
        await readJson(
          await api(f)[':id'].$patch({ param: param(id), json: { content } }),
          scope.signal,
        )
      ).document
    },
    async setKnowledgeDocumentFavorite(
      id: string,
      favorite: boolean,
      f?: typeof fetch,
    ) {
      return (
        await readJson(
          await api(f)[':id'].favorite.$patch({
            param: param(id),
            json: { favorite },
          }),
          scope.signal,
        )
      ).document
    },
    async deleteKnowledgeDocument(id: string, f?: typeof fetch) {
      return readEmpty(
        await api(f)[':id'].$delete({ param: param(id) }),
        scope.signal,
      )
    },
  }
}
