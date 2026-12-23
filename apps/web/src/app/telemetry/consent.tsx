import { useConsent } from './context'
export function DiagnosticsChoice() {
  const { available, allowed, setAllowed } = useConsent()
  if (!available) return null
  return (
    <div className="px-3 py-2 text-meta">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={allowed}
          onChange={event => setAllowed(event.target.checked)}
          aria-describedby="diagnostics-help"
        />
        发送诊断数据
      </label>
      <p id="diagnostics-help" className="mt-1 text-muted-foreground">
        为排查异常，阿里云将接收错误、性能、IP
        和设备信息。此选择适用于本站所有账号，取消后停止后续发送。
      </p>
    </div>
  )
}
