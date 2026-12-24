import { createFileRoute } from '@tanstack/react-router'
import { LandingPage } from '@/features/chat/pages/landing-page'

export const Route = createFileRoute('/')({
  component: LandingPage,
})
