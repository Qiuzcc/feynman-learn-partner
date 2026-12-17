import { RouterProvider } from '@tanstack/react-router'

import { FontSizeProvider } from '@/components/appearance/font-size-provider'
import { ThemeProvider } from '@/components/theme/theme-provider'

import { SessionProvider } from '@/features/auth/session-provider'
import { router } from './router'

/** 应用根：主题提供者 + Hash History 路由（Provider 在 routes/__root）。 */
export function App() {
  return (
    <ThemeProvider>
      <FontSizeProvider>
        <SessionProvider>
          <RouterProvider router={router} />
        </SessionProvider>
      </FontSizeProvider>
    </ThemeProvider>
  )
}
