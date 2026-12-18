import type { FC } from 'react'

export const ThreadWelcome: FC = () => {
  return (
    <div className="aui-thread-welcome-root mb-6 flex flex-col px-2">
      <p className="aui-thread-welcome-message-inner fade-in slide-in-from-bottom-1 animate-in fill-mode-both text-title font-medium tracking-tight duration-200">
        今天有什么可以帮你？
      </p>
    </div>
  )
}
