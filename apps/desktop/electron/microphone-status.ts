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

export async function requestMicrophone(
  trusted: boolean,
  read: () => string,
  ask: () => Promise<boolean>,
) {
  const status = microphoneStatus(trusted, 'darwin', read)
  if (status !== 'not-determined') return status
  try {
    const allowed = await ask()
    const current = microphoneStatus(trusted, 'darwin', read)
    return !allowed && current === 'granted' ? 'unknown' : current
  } catch {
    return 'unknown'
  }
}
