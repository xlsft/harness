import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { markRaw } from 'vue'
import { Code } from '@connectrpc/connect'
import { create } from '@bufbuild/protobuf'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import {
  ListScheduleRunsResponseSchema,
  ListSchedulesResponseSchema,
  ScheduleRunSchema,
  type ListScheduleRunsResponse,
  type ListSchedulesResponse
} from '~/gen/harness/agent/v1/schedules_pb'
import { useSessionStore } from '~/stores/session.store'
import { usePreferencesStore } from '~/stores/preferences.store'
import { useScheduleStore } from '~/stores/schedule.store'
import { MockTransport } from '~~/test/fixtures/transport'
import { emptyScheduleDraft, scheduleDraftOf } from '~/lib/schedule/types'

describe('schedule history', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useSessionStore().transport = markRaw(new MockTransport())
  })

  it('keeps scheduling off until explicit activation invalidates pending preference reads', async () => {
    const client = useSessionStore().transport!
    const preferences = usePreferencesStore()
    await client.updateUserPreferences({ schedulesEnabled: false })
    const previous = await client.getUserPreferences()
    const slow = Promise.withResolvers<typeof previous>()
    vi.spyOn(client, 'getUserPreferences').mockReturnValueOnce(slow.promise)
    const pending = preferences.read()
    await useScheduleStore().load()
    expect((await client.getUserPreferences()).schedulesEnabled).toBe(false)
    await useScheduleStore().enable()
    const fresh = preferences.read()
    slow.resolve(previous)
    await pending
    expect((await fresh).schedulesEnabled).toBe(true)
  })

  it('preserves validation and missing-schedule errors across the router', async () => {
    const schedules = useScheduleStore()
    await expect(schedules.save(emptyScheduleDraft())).rejects.toMatchObject({
      code: Code.InvalidArgument, rawMessage: 'a schedule needs a prompt'
    })
    await expect(schedules.remove('absent')).rejects.toMatchObject({
      code: Code.NotFound, rawMessage: 'no schedule absent'
    })
  })

  it('uses the same agent for schedule edits, device commands and run history', async () => {
    const schedules = useScheduleStore()
    const created = await schedules.save({ ...emptyScheduleDraft(), prompt: 'check releases', trigger: 'webhook' })
    const { id } = created
    expect(created.trigger?.webhookUrl).toBeTruthy()
    const updated = await schedules.save({ ...scheduleDraftOf(created), name: 'Releases' })
    expect(updated).toMatchObject({ id, name: 'Releases' })
    const rotated = await schedules.rotateWebhook(id)
    expect(rotated.trigger?.webhookUrl).toBeTruthy()
    expect(rotated.trigger?.webhookUrl).not.toBe(created.trigger?.webhookUrl)
    expect((await schedules.trust(id)).needsTrust).toBe(false)
    await schedules.load()
    const moved = await schedules.moveHere(id)
    expect(moved.deviceId).toBe(schedules.data?.deviceId)
    expect(moved.trigger?.webhookUrl).toBe(rotated.trigger?.webhookUrl)
    const result = await schedules.runNow(id)
    expect(result.queued).toBe(false)
    expect(result.schedule?.id).toBe(id)
    await schedules.loadRuns(id)
    expect(schedules.runs).toMatchObject([{ scheduleId: id }])
    await schedules.loadRuns()
    await expect(schedules.remove(id)).resolves.toBeUndefined()
    await schedules.load({ force: true })
    expect(schedules.data?.schedules.some(row => row.id === id)).toBe(false)
  })

  it('shares a slow poll but lets a mutation refresh replace it', async () => {
    const schedules = useScheduleStore()
    const api = useSessionStore().transport!.rpc(AgentService)
    const initial = await api.listSchedules({})
    const delayed = Promise.withResolvers<ListSchedulesResponse>()
    const list = vi.spyOn(api, 'listSchedules').mockReturnValueOnce(delayed.promise)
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
    const delayed = Promise.withResolvers<ListSchedulesResponse>()
    vi.spyOn(session.transport!.rpc(AgentService), 'listSchedules').mockReturnValueOnce(delayed.promise)
    const old = schedules.load()
    session.transport = markRaw(new MockTransport())
    vi.spyOn(session.transport.rpc(AgentService), 'listSchedules').mockRejectedValueOnce(new Error('offline'))
    await expect(schedules.load()).rejects.toThrow('offline')
    await schedules.load()
    delayed.resolve(create(ListSchedulesResponseSchema, { ...schedules.data!, deviceId: 'old' }))
    await old
    expect(schedules.data?.deviceId).toBe('dev_mock')
  })

  it('ignores late history from another schedule', async () => {
    const schedules = useScheduleStore()
    const api = useSessionStore().transport!.rpc(AgentService)
    const delayed = Promise.withResolvers<ListScheduleRunsResponse>()
    const latest = [create(ScheduleRunSchema)]
    vi.spyOn(api, 'listScheduleRuns').mockReturnValueOnce(delayed.promise).mockResolvedValueOnce(create(ListScheduleRunsResponseSchema, { runs: latest }))
    const pending = schedules.loadRuns('old')
    await schedules.loadRuns('new')
    delayed.resolve(create(ListScheduleRunsResponseSchema))
    await pending
    expect(schedules.openRuns).toBe('new')
    expect(schedules.runs).toEqual(latest)
  })

  it('drops schedule history when changing machines', async () => {
    const schedules = useScheduleStore()
    await schedules.load()
    vi.spyOn(useSessionStore().transport!.rpc(AgentService), 'listScheduleRuns').mockResolvedValue(create(ListScheduleRunsResponseSchema, { runs: [{}] }))
    const pending = schedules.loadRuns('old')
    useSessionStore().transport = markRaw(new MockTransport())
    await pending
    expect(schedules.openRuns).toBeUndefined()
    expect(schedules.data).toBeUndefined()
    expect(schedules.runs).toEqual([])
  })
})
