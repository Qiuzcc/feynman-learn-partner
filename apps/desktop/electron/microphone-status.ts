export function microphoneStatus(
  trusted: boolean,
  platform: NodeJS.Platform,
  read: () => string,
) {
  if (!trusted || platform !== 'darwin') return 'unknown'
  try {
    const status = read()
    return ['granted', 'denied', 'restricted', 'not-determined'].includes(
      status,
    )
      ? status
      : 'unknown'
  } catch {
    return 'unknown'
  }
}
