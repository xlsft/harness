// Shared formatting of the limits UI (LimitsBlock, UsageLimitBanner, SettingsAcpAgents, ComposerFooter):
// one percent precision and one reset countdown everywhere.

/** A used-share percent with at most one decimal and no noise: 74%, 74.3%, 100%. */
export function formatPercent(pct: number): string {
  const r = Math.round(Math.max(0, pct) * 10) / 10
  return `${Number.isInteger(r) ? r : r.toFixed(1)}%`
}

/** How close a limit is to running out: the one set of thresholds every bar and the footer ring colours by. */
export type UsageTone = 'ok' | 'warn' | 'bad'

/** 90% and up is bad, 70% and up warns, anything less is fine. */
export function usageTone(pct: number): UsageTone {
  return pct >= 90 ? 'bad' : pct >= 70 ? 'warn' : 'ok'
}

/**
 * Time until a limit window resets, as `HH:MM` under a day and whole days above; '' when the time is
 * unknown or already past. Minutes round up, so a window about to reset never reads 00:00.
 */
export function formatResetIn(resetsAt: string, now = Date.now()): string {
  const ms = Date.parse(resetsAt) - now
  if (!resetsAt || Number.isNaN(ms) || ms <= 0) return ''
  const h = Math.floor(ms / 3_600_000)
  if (h >= 24) return `${Math.round(h / 24)}d`
  const totalMin = Math.ceil(ms / 60_000)
  return `${String(Math.floor(totalMin / 60)).padStart(2, '0')}:${String(totalMin % 60).padStart(2, '0')}`
}
