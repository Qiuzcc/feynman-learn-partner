import type { ComponentProps } from 'react'

/** 共用脸部配色，每个形象按光照方向调整高光位置。 */
export function MintGradient({
  midtone,
  ...props
}: ComponentProps<'radialGradient'> & { midtone: number }) {
  return (
    <radialGradient {...props}>
      <stop stopColor="#f1fffb" />
      <stop offset={midtone} stopColor="#b7f3e1" />
      <stop offset=".86" stopColor="#73d9c9" />
      <stop offset="1" stopColor="#50b5b9" />
    </radialGradient>
  )
}
