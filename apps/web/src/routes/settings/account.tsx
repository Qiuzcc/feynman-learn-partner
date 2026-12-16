import { createFileRoute } from '@tanstack/react-router'
import { useSession } from '@/features/auth/session-provider'

export const Route = createFileRoute('/settings/account')({
  component: function Account() {
    const { state } = useSession()
    if (state.kind !== 'ready') return null
    return (
      <section>
        <h2>账户设置</h2>
        <p>{state.account.name}</p>
        <p>{state.account.email}</p>
      </section>
    )
  },
})
