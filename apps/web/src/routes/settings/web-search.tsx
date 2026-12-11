import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/settings/web-search')({
  component: WebSearchRouteComponent,
})

function WebSearchRouteComponent() {
  return <h1 className="text-lg font-medium">Web Search</h1>
}
