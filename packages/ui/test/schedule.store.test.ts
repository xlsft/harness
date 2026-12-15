import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { markRaw } from 'vue'
import { create } from '@bufbuild/protobuf'
import { ScheduleRunSchema } from '~/gen/harness/agent/v1/schedules_pb'
import { useSessionStore } from '~/stores/session.store'
import { useScheduleStore } from '~/stores/schedule.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'
import type { ScheduleRun } from '~/lib/schedule/types'

describe('schedule history', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useSessionStore().transport = markRaw(new MockTransport())
  })

  it('ignores late history from another schedule', async () => {
    const schedules = useScheduleStore()
    const api = useSessionStore().transport!.schedules()
    const delayed = Promise.withResolvers<ScheduleRun[]>()
    const latest = [create(ScheduleRunSchema)]
    vi.spyOn(api, 'runs').mockReturnValueOnce(delayed.promise).mockResolvedValueOnce(latest)
    const pending = schedules.loadRuns('old')
    await schedules.loadRuns('new')
    delayed.resolve([])
    await pending
    expect(schedules.openRuns).toBe('new')
    expect(schedules.runs).toEqual(latest)
  })

  it('drops schedule history when changing machines', async () => {
    const schedules = useScheduleStore()
    await schedules.load()
    vi.spyOn(useSessionStore().transport!.schedules(), 'runs').mockResolvedValue([create(ScheduleRunSchema)])
    const pending = schedules.loadRuns('old')
    useSessionStore().transport = markRaw(new MockTransport())
    await pending
    expect(schedules.openRuns).toBeUndefined()
    expect(schedules.data).toBeUndefined()
    expect(schedules.runs).toEqual([])
  })
})
