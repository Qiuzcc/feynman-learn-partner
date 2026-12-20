export type SpeechEvent =
  | { type: 'ready' }
  | { type: 'partial'; text: string }
  | { type: 'final'; key: string; text: string }
  | { type: 'done' }
  | {
      type: 'error'
      code: 'auth' | 'timeout' | 'network' | 'provider' | 'protocol'
    }

export interface SpeechStream {
  /** Mono PCM16LE at 16 kHz. Send only after ready and before finish. */
  send(pcm: Uint8Array): void
  /** Resolves on termination. Only the done event indicates success. */
  finish(): Promise<void>
  /** Silently terminates the stream and releases any pending finish. */
  abort(): void
}
