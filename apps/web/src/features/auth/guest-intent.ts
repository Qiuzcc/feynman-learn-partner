import type { PublicServiceIssue } from '@feynman-learn-partner/contracts'

export type GuestIntent =
  { type: 'send'; text: string } | { type: 'knowledge' | 'retellings' }

export type GuestEntryProblem = {
  source: GuestIntent['type']
  issue: PublicServiceIssue | undefined
}
