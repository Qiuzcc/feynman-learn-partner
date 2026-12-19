import type { PropsWithChildren } from 'react'
import { FontSizeProvider } from '@/components/appearance/font-size-provider'
import { ThemeProvider } from '@/components/theme/theme-provider'

import { SessionProvider } from '@/features/auth/session-provider'

export function AppProviders({ children }: PropsWithChildren) {
  return (
    <ThemeProvider>
      <FontSizeProvider>
        <SessionProvider>{children}</SessionProvider>
      </FontSizeProvider>
    </ThemeProvider>
  )
}
