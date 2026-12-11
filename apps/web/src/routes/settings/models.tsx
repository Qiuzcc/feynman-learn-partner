import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/settings/models')({
  component: ModelsRouteComponent,
})

function ModelsRouteComponent() {
  return <h1 className="text-lg font-medium">模型管理</h1>
}
