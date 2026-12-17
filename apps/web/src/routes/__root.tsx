import { createRootRoute } from '@tanstack/react-router'
import { WorkspaceGate } from '@/app/workspace/workspace-gate'

export const Route = createRootRoute({ component: WorkspaceGate })
