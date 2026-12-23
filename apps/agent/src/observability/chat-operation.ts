import type { OperationHandle, Result } from './operation'
import { classifyPublicIssue } from './public-issue'
export function observeChat(handle: OperationHandle) {
  let reason: Result | undefined
  const note = (value: Result) => {
    reason ??= value
  }
  return {
    firstText: () => handle.mark('first_text'),
    generation: () => handle.mark('generation'),
    note,
    issue(input: unknown, terminal = true) {
      const issue = classifyPublicIssue(input)
      if (!issue) return false
      handle.issue(issue)
      if (terminal) note(issue)
      return true
    },
    settle: () => handle.finish(reason ?? { outcome: 'succeeded' }),
  }
}
