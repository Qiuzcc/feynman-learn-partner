export const loadMermaid = () => import('mermaid')
export async function preloadMermaid(): Promise<void> {
  await loadMermaid()
}
