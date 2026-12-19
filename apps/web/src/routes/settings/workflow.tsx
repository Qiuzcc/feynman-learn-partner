import { createFileRoute } from '@tanstack/react-router'

import { WorkflowSettings } from '@/features/settings/workflow-settings'

export const Route = createFileRoute('/settings/workflow')({
  component: WorkflowSettings,
})
