interface Window {
  diagnostics?: {
    microphoneStatus?(): Promise<unknown>
    read(): Promise<unknown>
    onDisabled(fn: () => void): () => void
  }
  ArmsEventBridge?: { send(payload: string): void }
}
declare module 'virtual:rum-renderer' {
  export class ArmsRum {
    init(config: unknown): void
    destroy(): void
    sendCustom(payload: object): void
    sendException(error: unknown): void
    startView(name: string): void
    getCollectors(): { destroy?: () => void }[]
  }
}
