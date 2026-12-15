import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { markRaw } from 'vue'
import { create } from '@bufbuild/protobuf'
import { ScheduleRunSchema } from '~/gen/harness/agent/v1/schedules_pb'
import { useSessionStore } from '~/stores/session.store'
import { usePreferencesStore } from '~/stores/preferences.store'
import { useScheduleStore } from '~/stores/schedule.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'
import type { ScheduleList, ScheduleRun } from '~/lib/schedule/types'

describe('schedule history', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useSessionStore().transport = markRaw(new MockTransport())
  })

  it('invalidates pending preference reads when a visit enables scheduling', async () => {
    const client = useSessionStore().transport!
    const preferences = usePreferencesStore()
    await client.updateUserPreferences({ schedulesEnabled: false })
    const previous = await client.getUserPreferences()
    const slow = Promise.withResolvers<typeof previous>()
    vi.spyOn(client, 'getUserPreferences').mockReturnValueOnce(slow.promise)
    const pending = preferences.read()
    await useScheduleStore().load()
    const fresh = preferences.read()
    slow.resolve(previous)
    await pending
    expect((await fresh).schedulesEnabled).toBe(true)
  })

  it('shares a slow poll but lets a mutation refresh replace it', async () => {
    const schedules = useScheduleStore()
    const api = useSessionStore().transport!.schedules()
    const initial = await api.list()
    const delayed = Promise.withResolvers<ScheduleList>()
    const list = vi.spyOn(api, 'list').mockReturnValueOnce(delayed.promise)
    const readers = [schedules.load(), schedules.load()]
    await schedules.setPaused(initial.schedules[0]!.id, true)
    await schedules.load({ force: true })
    delayed.resolve(initial)
    await Promise.all(readers)
    expect(list).toHaveBeenCalledTimes(2)
    expect(schedules.data?.schedules[0]?.paused).toBe(true)
  })

  it('allows retry after failure and drops pending reads on reconnect', async () => {
    const schedules = useScheduleStore()
    const session = useSessionStore()
    const delayed = Promise.withResolvers<ScheduleList>()
    vi.spyOn(session.transport!.schedules(), 'list').mockReturnValueOnce(delayed.promise)
    const old = schedules.load()
    session.transport = markRaw(new MockTransport())
    vi.spyOn(session.transport.schedules(), 'list').mockRejectedValueOnce(new Error('offline'))
    await expect(schedules.load()).rejects.toThrow('offline')
    await schedules.load()
    delayed.resolve({ ...schedules.data!, deviceId: 'old' })
    await old
    expect(schedules.data?.deviceId).toBe('dev_mock')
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
