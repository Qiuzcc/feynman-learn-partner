import {
  ArrowRightIcon,
  FileTextIcon,
  MessageCircleQuestionIcon,
  MicIcon,
} from 'lucide-react'

import { ThinkingMascot } from '@/components/mascots/thinking-mascot'
import { KNOWLEDGE_DOC_COMMAND } from '@/lib/slash-commands'

export function WelcomeHero() {
  return (
    <div className="aui-thread-welcome-root fade-in slide-in-from-bottom-1 animate-in fill-mode-both mb-6 flex shrink-0 flex-col items-center text-center duration-200 @min-[640px]:mb-[30px]">
      <div className="relative isolate mb-4 w-[100px] before:absolute before:-inset-x-1/3 before:-inset-y-1/4 before:-z-10 before:bg-radial before:from-[#ccf6ee]/70 before:to-transparent before:to-70% dark:before:from-[#154641]/70 @min-[640px]:w-[114px]">
        <ThinkingMascot className="w-full overflow-visible drop-shadow-[0_5px_6px_#167a7921]" />
      </div>
      <h1 className="text-3xl leading-tight font-bold tracking-tight text-balance [--text-3xl:min(2rem,7.4cqw)]">
        费曼学习法 · 从问题到理解
      </h1>
      <p className="mt-2.5 text-meta text-balance text-muted-foreground @min-[640px]:text-body">
        <span className="inline-block">把好奇变成结构化知识，</span>
        <span className="inline-block">再用自己的话讲清楚</span>
      </p>
      <ol
        aria-label="使用流程"
        className="mt-6 flex items-center justify-center gap-1.5 text-caption font-medium text-foreground/75 @min-[420px]:gap-3 @min-[420px]:text-meta @min-[620px]:gap-4"
      >
        <li className="flex items-center gap-1.5 whitespace-nowrap">
          <MessageCircleQuestionIcon
            className="size-4 text-primary @max-[380px]:hidden @min-[620px]:size-[18px]"
            aria-hidden
          />
          提问
        </li>
        <li aria-hidden="true" role="presentation">
          <ArrowRightIcon className="size-3.5 text-muted-foreground/60" />
        </li>
        <li className="flex flex-col items-center gap-1 @min-[620px]:flex-row @min-[620px]:gap-2">
          <span className="flex items-center gap-1.5">
            <FileTextIcon
              className="size-[18px] text-violet-500 dark:text-violet-300 @max-[420px]:hidden"
              aria-hidden
            />
            <code className="rounded-md bg-primary-soft px-2 py-0.5 font-mono font-semibold whitespace-nowrap text-primary">
              /{KNOWLEDGE_DOC_COMMAND.label}
            </code>
          </span>
          <span className="text-caption font-normal text-muted-foreground">
            自动生成大纲和正文
          </span>
        </li>
        <li aria-hidden="true" role="presentation">
          <ArrowRightIcon className="size-3.5 text-muted-foreground/60" />
        </li>
        <li className="flex items-center gap-1.5 whitespace-nowrap">
          <MicIcon
            className="size-4 text-teal-600 dark:text-teal-300 @max-[380px]:hidden @min-[620px]:size-[18px]"
            aria-hidden
          />
          费曼复述
        </li>
      </ol>
    </div>
  )
}
