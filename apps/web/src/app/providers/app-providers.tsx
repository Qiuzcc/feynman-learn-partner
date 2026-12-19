import { clearMermaidOwner } from '@/lib/storage/mermaid-store'
import type { PropsWithChildren } from 'react'
import { FontSizeProvider } from '@/components/appearance/font-size-provider'
import { ThemeProvider } from '@/components/theme/theme-provider'

import { SessionProvider } from '@/features/auth/session-provider'

export function AppProviders({ children }: PropsWithChildren) {
  return (
    <ThemeProvider>
      <FontSizeProvider>
        <SessionProvider onSignOutTarget={clearMermaidOwner}>
          {children}
        </SessionProvider>
      </FontSizeProvider>
    </ThemeProvider>
  )
}
