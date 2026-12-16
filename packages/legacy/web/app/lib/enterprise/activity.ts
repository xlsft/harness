import type { AuditEventView } from './types'

const ACTIVITY_INTERVALS = 12

/**
 * Summarize the loaded audit pages, preserving empty intervals between events.
 * @param events Matching events in newest-first order.
 * @returns Totals, distinct named actors and equally spaced time buckets.
 */
export function summarizeActivity(events: readonly AuditEventView[]) {
  const first = Date.parse(events.at(-1)?.at ?? '')
  const last = Date.parse(events[0]?.at ?? '')
  const span = last - first
  const step = Math.max(1, Math.ceil((span + 1) / ACTIVITY_INTERVALS))
  const buckets = Array.from({ length: events.length ? Math.ceil((span + 1) / step) : 0 }, (_, index) => ({
    start: first + index * step,
    end: Math.min(last, first + (index + 1) * step - 1),
    success: 0,
    failure: 0
  }))
  const actors = new Set<string>()
  let failed = 0
  let succeeded = 0
  for (const event of events) {
    const actor = event.actorId || event.actor
    if (actor) actors.add(actor)
    const bucket = buckets[Math.floor((Date.parse(event.at) - first) / step)]
    if (event.outcome === 'failure') {
      failed++
      if (bucket) bucket.failure++
    }
    if (event.outcome === 'success') {
      succeeded++
      if (bucket) bucket.success++
    }
  }
  return { actors: actors.size, failed, succeeded, buckets, peak: Math.max(1, ...buckets.map(bucket => bucket.failure + bucket.success)) }
}
