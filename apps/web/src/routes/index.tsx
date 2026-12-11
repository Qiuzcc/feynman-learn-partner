import { createFileRoute } from '@tanstack/react-router'

import { LandingPage } from '@/features/chat/landing-page'

export const Route = createFileRoute('/')({
  component: LandingPage,
})
