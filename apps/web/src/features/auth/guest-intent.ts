export type GuestIntent =
  { type: 'send'; text: string } | { type: 'knowledge' | 'retellings' }
