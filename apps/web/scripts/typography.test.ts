import { ESLint } from 'eslint'
import { expect, it } from 'vitest'

const eslint = new ESLint({ cwd: process.cwd() })
const normal = 'src/components/welcome-hero.tsx'
const exempt = 'src/components/assistant-ui/elements/markdown-text.tsx'
const standard = [
  'text-3xl',
  'sm:text-9xl/8',
  'text-sm!',
  '!text-xl',
  'text-2xs',
  'data-[active=true]:text-base',
]
const arbitrary = [
  'text-[13px]',
  'text-[.875rem]',
  'text-[length:var(--size)]',
  'text-[min(2rem,7cqw)]',
  'text-[max(1rem,2vw)]',
  'text-[calc(1em+2px)]',
  'text-[var(--s)]',
  'sm:[font-size:clamp(1rem,2vw,2rem)]',
  '@max-[761px]:[--text-3xl:1.5625rem]',
]
const allowed = [
  'text-foreground',
  'text-[#192849]',
  'text-[color:var(--ink)]',
  'text-center',
  'text-ellipsis',
  'hover:text-hero',
  'text-page',
  'text-stat',
  'text-body',
]
for (const filePath of [normal, exempt]) {
  it.each([...standard, ...arbitrary, ...allowed])(
    'checks %s in ' + filePath,
    async value => {
      const restricted =
        arbitrary.includes(value) ||
        (filePath === normal && standard.includes(value))
      for (const attr of ['"' + value + '"', '{cn("' + value + '")}']) {
        const [report] = await eslint.lintText(
          'const node = <div className=' + attr + ' />',
          { filePath },
        )
        expect(report.fatalErrorCount).toBe(0)
        expect(
          report.messages
            .filter(
              m => m.ruleId === 'better-tailwindcss/no-restricted-classes',
            )
            .map(m => m.severity),
          attr,
        ).toEqual(restricted ? [1] : [])
      }
    },
  )
}
