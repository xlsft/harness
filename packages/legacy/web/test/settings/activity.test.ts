import { create } from '@bufbuild/protobuf'
import { expect, it } from 'vitest'
import { AuditEventSchema } from '~/gen/harness/auth/v1/audit_pb'
import { auditEventView } from '~/lib/enterprise/connect'
import { summarizeActivity } from '~/lib/enterprise/activity'

function event(at: string, outcome: string, actorId?: string) {
  return auditEventView(create(AuditEventSchema, { at, outcome, actorId }))
}

it('counts paired outcomes once and keeps quiet intervals empty', () => {
  const summary = summarizeActivity([
    event('2026-12-16T12:00:00Z', 'failure'),
    event('2026-12-16T01:00:01+01:00', 'success', 'one'),
    event('2026-12-16T00:00:00Z', 'failure', 'one')
  ])
  expect(summary).toMatchObject({ peak: 2, actors: 1, succeeded: 1, failed: 2 })
  expect(summary.buckets[0]).toMatchObject({ success: 1, failure: 1 })
  expect(summary.buckets.at(-1)).toMatchObject({ success: 0, failure: 1 })
  expect(summary.buckets.slice(1, -1).every(bucket => !bucket.success && !bucket.failure)).toBe(true)
})

it('keeps a single instant together and clears the chart on an empty query', () => {
  const row = event('2026-12-16T12:00:00Z', 'success', 'one')
  expect(summarizeActivity([row, row]).buckets).toMatchObject([{ success: 2, failure: 0 }])
  expect(summarizeActivity([]).buckets).toEqual([])
})
