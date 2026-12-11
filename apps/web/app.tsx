import { AppShell } from '@/components/app/app-shell'
import { ThemeProvider } from '@/components/theme/theme-provider'

/** 应用根：主题提供者 + 外壳（路由由 AppShell 内的 HashRouter 承载）。 */
export function App() {
  return (
    <ThemeProvider>
      <AppShell />
    </ThemeProvider>
  )
}
