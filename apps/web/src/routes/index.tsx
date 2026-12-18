import { createFileRoute } from '@tanstack/react-router'

import { GuestHome } from '@/features/auth/guest-home'
import { useOptionalWorkspaceScope } from '@/components/workspace/workspace-scope'
import { LandingPage } from '@/features/chat/pages/landing-page'

export const Route = createFileRoute('/')({
  component: function Home() {
    return useOptionalWorkspaceScope() ? <LandingPage /> : <GuestHome />
  },
})
