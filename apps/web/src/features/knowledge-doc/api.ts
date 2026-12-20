import type { KnowledgeDocResumePayload } from '@/lib/http/rpc-types'
import type { Scope } from '@/lib/workspace'
import { workspaceClient, readEmpty, readJson } from '@/lib/http/rpc'
export function runApi(scope: Scope) {
  const api = (fetchImpl?: typeof fetch) =>
    workspaceClient(scope, fetchImpl)['knowledge-docs'].runs
  const param = (runId: string) => ({ runId: encodeURIComponent(runId) })
  return {
    async startKnowledgeDocRun(threadId: string, f?: typeof fetch) {
      return readJson(await api(f).$post({ json: { threadId } }), scope.signal)
    },
    async listKnowledgeDocRuns(threadId: string, f?: typeof fetch) {
      return (
        await readJson(await api(f).$get({ query: { threadId } }), scope.signal)
      ).runs
    },
    async getKnowledgeDocRun(id: string, f?: typeof fetch) {
      return (
        await readJson(
          await api(f)[':runId'].$get({ param: param(id) }),
          scope.signal,
        )
      ).run
    },
    async cancelKnowledgeDocRun(
      id: string,
      discardDraft: boolean,
      f?: typeof fetch,
    ) {
      return (
        await readJson(
          await api(f)[':runId'].cancel.$post({
            param: param(id),
            json: { discardDraft },
          }),
          scope.signal,
        )
      ).run
    },
    async resumeKnowledgeDocRun(
      id: string,
      payload: KnowledgeDocResumePayload,
      f?: typeof fetch,
    ) {
      return readJson(
        await api(f)[':runId'].resume.$post({
          param: param(id),
          json: payload,
        }),
        scope.signal,
      )
    },
    async saveKnowledgeDocDraft(id: string, content: string, f?: typeof fetch) {
      return readEmpty(
        await api(f)[':runId'].draft.$patch({
          param: param(id),
          json: { content },
        }),
        scope.signal,
      )
    },
  }
}
