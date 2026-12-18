const pad = (value: number) => String(value).padStart(2, '0')

export function formatMessageTime(
  value: unknown,
  now = new Date(),
): string | null {
  if (typeof value !== 'string') return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null

  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()

  return isToday
    ? time
    : `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${time}`
}
