import { createFileRoute } from '@tanstack/react-router'
import { AiServices } from '@/features/settings/ai-services'
export const Route = createFileRoute('/settings/ai-services')({
  component: AiServices,
})
