// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { computed, h, markRaw, ref, Suspense, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Page from '~/components/scheduled/Page.vue'
import { create } from '@bufbuild/protobuf'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import {
  ListScheduleRunsResponseSchema,
  RunScheduleNowResponseSchema,
  type ListScheduleRunsResponse,
  type RunScheduleNowResponse
} from '~/gen/harness/agent/v1/schedules_pb'
import { SCHEDULE_REFRESH, useScheduleStore } from '~/stores/schedule.store'
import { useSessionStore } from '~/stores/session.store'
import { tt } from '~~/modules/locales/runtime'
import { MockTransport } from '~~/test/fixtures/transport'
import UiIconButton from '~~/modules/ui/components/element/icon-button/IconButton.vue'

enableAutoUnmount(afterEach)
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function setup() {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const pinia = createPinia()
  setActivePinia(pinia)
  const session = useSessionStore()
  session.transport = markRaw(new MockTransport())
  const api = session.transport.rpc(AgentService)
  const list = vi.spyOn(api, 'listSchedules')
  for (const [key, value] of Object.entries({ useSessionStore, useRoute: () => ({ path: '/scheduled' }), computed, ref, watch, tt })) vi.stubGlobal(key, value)
  const slot = { template: '<div><slot /></div>' }
  const wrapper = mount({ render: () => h(Suspense, null, { default: () => h(Page) }) }, {
    global: {
      plugins: [pinia],
      mocks: { tt },
      components: { UiIconButton },
      stubs: {
        PageShell: slot, UTooltip: slot, UiNotice: slot, UiMonogram: true, UiIcon: true, UiTabs: true,
        UiButton: true, UiEmpty: true, UiLoader: true, ScheduledModal: true
      }
    }
  })
  await flushPromises()
  const button = (label: string) => wrapper.get<HTMLButtonElement>(`button[aria-label="${label}"]`)
  return { wrapper, button, session, api, list }
}

it('keeps explicit history reads separate from polling and releases the selection when leaving', async () => {
  const { button, api, list, wrapper } = await setup()
  const pending = Promise.withResolvers<ListScheduleRunsResponse>()
  vi.spyOn(api, 'listScheduleRuns').mockReturnValueOnce(pending.promise)
  await button('History').trigger('click')
  expect(button('History').element.disabled).toBe(true)
  await vi.advanceTimersByTimeAsync(SCHEDULE_REFRESH)
  expect(list).toHaveBeenCalledOnce()
  pending.resolve(create(ListScheduleRunsResponseSchema))
  await flushPromises()
  expect(button('History').attributes('aria-pressed')).toBe('true')
  await vi.advanceTimersByTimeAsync(SCHEDULE_REFRESH)
  expect(list).toHaveBeenCalledTimes(2)
  wrapper.unmount()
  expect(useScheduleStore().openRuns).toBeUndefined()
  await vi.advanceTimersByTimeAsync(SCHEDULE_REFRESH)
  expect(list).toHaveBeenCalledTimes(2)
})

it('refreshes once per accepted command and retries a rejected change without a reload', async () => {
  const { button, api, list, wrapper } = await setup()
  vi.spyOn(api, 'setSchedulePaused').mockRejectedValueOnce(new Error('[unavailable] Try later'))
  await button('Pause').trigger('click')
  await flushPromises()
  expect(wrapper.text()).toContain('Try later')
  expect(list).toHaveBeenCalledOnce()
  await button('Pause').trigger('click')
  await flushPromises()
  expect(list).toHaveBeenCalledTimes(2)
  expect(button('Resume').element.disabled).toBe(false)
  expect(wrapper.text()).not.toContain('Try later')
})

it('isolates late run notices, refreshes and locks from the next server', async () => {
  const { button, session, api, wrapper } = await setup()
  const previous = Promise.withResolvers<RunScheduleNowResponse>()
  vi.spyOn(api, 'runScheduleNow').mockReturnValueOnce(previous.promise)
  await button('Run now').trigger('click')
  expect(button('Delete').element.disabled).toBe(true)
  const next = markRaw(new MockTransport())
  const nextApi = next.rpc(AgentService)
  const list = vi.spyOn(nextApi, 'listSchedules')
  session.transport = next
  await flushPromises()
  expect(button('Run now').element.disabled).toBe(false)
  const current = Promise.withResolvers<RunScheduleNowResponse>()
  vi.spyOn(nextApi, 'runScheduleNow').mockReturnValueOnce(current.promise)
  await button('Run now').trigger('click')
  previous.resolve(create(RunScheduleNowResponseSchema, { queuedOnOtherDevice: true }))
  await flushPromises()
  expect(wrapper.text()).not.toContain('Asked')
  expect(button('Run now').element.disabled).toBe(true)
  expect(list).toHaveBeenCalledOnce()
  current.resolve(create(RunScheduleNowResponseSchema, { queuedOnOtherDevice: true }))
  await flushPromises()
  expect(list).toHaveBeenCalledTimes(2)
  expect(wrapper.text()).toContain('Asked this machine to run it')
})
