import { createFileRoute } from '@tanstack/react-router'

import { useContext } from 'react'
import { GuestHome } from '@/features/auth/guest-home'
import { ConversationsContext } from '@/features/chat/conversations-provider'
import { LandingPage } from '@/features/chat/landing-page'

export const Route = createFileRoute('/')({
  component: function Home() {
    return useContext(ConversationsContext) ? <LandingPage /> : <GuestHome />
  },
})
