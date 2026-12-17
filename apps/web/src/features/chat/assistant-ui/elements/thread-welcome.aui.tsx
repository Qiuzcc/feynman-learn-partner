import { KNOWLEDGE_DOC_COMMAND_LABEL } from '@/features/chat/assistant-ui/elements/slash-command.aui'

import {
  ArrowRightIcon,
  MessageCircleQuestionIcon,
  MicIcon,
} from 'lucide-react'
import { type FC } from 'react'

export const ThreadWelcome: FC = () => {
  return (
    <div className="aui-thread-welcome-root fade-in slide-in-from-bottom-1 animate-in fill-mode-both mb-6 flex flex-col items-center gap-1 px-2 text-center duration-200">
      <p className="text-title font-semibold tracking-tight">
        费曼学习法 · 从问题到理解
      </p>
      <p className="text-meta text-muted-foreground">
        把好奇变成结构化知识，再用自己的话讲清楚
      </p>
      <ol
        aria-label="使用流程"
        className="mt-4 flex list-none flex-wrap items-center justify-center gap-2 text-meta font-medium"
      >
        <li className="flex items-center gap-1.5">
          <MessageCircleQuestionIcon
            className="text-primary size-4"
            aria-hidden
          />
          提问
        </li>
        <li aria-hidden role="presentation" className="text-muted-foreground">
          <ArrowRightIcon className="size-3.5" />
        </li>
        <li className="border-primary/45 bg-primary-soft/45 inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-dashed px-3 py-1">
          <code className="bg-primary-soft text-primary border-primary/25 rounded-md border px-1.5 py-0.5 font-mono text-caption font-semibold">
            /{KNOWLEDGE_DOC_COMMAND_LABEL}
          </code>
          <span className="text-muted-foreground text-caption font-normal">
            大纲 → 文档，自动完成
          </span>
        </li>
        <li aria-hidden role="presentation" className="text-muted-foreground">
          <ArrowRightIcon className="size-3.5" />
        </li>
        <li className="flex items-center gap-1.5">
          <MicIcon className="text-primary size-4" aria-hidden />
          费曼复述
        </li>
      </ol>
    </div>
  )
}
