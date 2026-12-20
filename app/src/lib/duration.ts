/** How long something took, as a person says it at a glance: 0.1s, 4.6s, 18s, 1m 4s, 1h 2m. Tenths while it is under
 *  ten seconds, then whole seconds, minutes and hours, each rounded as a whole. */
export function formatDuration(ms: number): string {
  if (ms < 9_950) return `${Math.max(0.1, Math.round(ms / 100) / 10).toFixed(1)}s`
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`
  const rounded = Math.round(seconds / 60)
  return `${Math.floor(rounded / 60)}h ${rounded % 60}m`
}
