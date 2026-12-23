interface Window {
  diagnostics?: {
    read(): Promise<unknown>
    onDisabled(fn: () => void): () => void
  }
  ArmsEventBridge?: { send(payload: string): void }
}
declare module 'virtual:rum-renderer' {
  export class ArmsRum {
    init(config: unknown): void
    destroy(): void
    sendException(error: unknown): void
    startView(name: string): void
    getCollectors(): { destroy?: () => void }[]
  }
}
