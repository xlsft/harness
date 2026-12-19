// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useRunnerDirectory } from '~/composables/hosts/useRunnerDirectory'
import { computed, effectScope, nextTick, shallowRef, markRaw, reactive, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import SettingsHostsSessions from '~/components/settings/hosts/Sessions.vue'
import Runners from '~/components/settings/hosts/Runners.vue'
import { MockHostsApi } from '~~/test/fixtures/settings/hosts'
import type { CloudSessionView } from '~/lib/hosts/types'
import { useAccessStore } from '~/stores/access.store'
import { useHostsStore } from '~/stores/hosts.store'
import { useSessionStore } from '~/stores/session.store'
import { tt } from '~~/modules/locales/runtime'
import { MockTransport } from '~~/test/fixtures/transport'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

async function setup() {
  setActivePinia(createPinia())
  const transport = markRaw(new MockTransport())
  useSessionStore().transport = transport
  const hosts = useHostsStore()
  const api = new MockHostsApi()
  const runner = (await api.list()).find(host => host.scope === 'cloud')!
  const session = api.cloudSessions[0]!
  for (const [name, value] of Object.entries({ computed, reactive, ref, watch, tt, useHostsStore, useToast: () => ({ add: vi.fn() }) })) vi.stubGlobal(name, value)
  const show = () => mount(Runners, {
    props: { runners: [runner], groups: [] },
    global: {
      components: { UiButton, SettingsHostsSessions },
      stubs: { SettingsSecret: true, UiNotice: true, UiSelect: true, SettingsHostsConfig: true, UiToggle: true, UiInput: true, SettingsHostsRegistration: true },
      mocks: { tt }
    }
  })
  return { runner, hosts, session, show, transport }
}

it('discards delayed session lists when the runner directory changes', async () => {
  const { hosts, runner, session, show } = await setup()
  const first = Promise.withResolvers<CloudSessionView[]>()
  vi.spyOn(hosts, 'listCloudSessions').mockReturnValueOnce(first.promise).mockResolvedValue([{ ...session, repositoryKey: 'current' }])
  const wrapper = show()
  await wrapper.setProps({ runners: [{ ...runner, id: 'replacement' }] })
  await flushPromises()
  expect(wrapper.text()).toContain('current')
  first.resolve([{ ...session, repositoryKey: 'outdated' }])
  await flushPromises()
  expect(wrapper.text()).not.toContain('outdated')
})

it('serializes stop and end for the same container until its list refreshes', async () => {
  const { hosts, session, show } = await setup()
  const pending = Promise.withResolvers<CloudSessionView[]>()
  const list = vi.spyOn(hosts, 'listCloudSessions').mockResolvedValueOnce([session]).mockReturnValueOnce(pending.promise)
  const stop = vi.spyOn(hosts, 'stopCloudSession').mockResolvedValue(session)
  const wrapper = show()
  await flushPromises()
  const click = (label: string) => wrapper.findAll('button').find(button => button.text() === label)!.trigger('click')
  await click('Remove container')
  await flushPromises()
  await click('End')
  expect(stop).toHaveBeenCalledExactlyOnceWith(session.id, false)
  expect(list).toHaveBeenCalledTimes(2)
  pending.resolve([])
  await flushPromises()
  expect(wrapper.text()).not.toContain(session.repositoryKey)
})

it('drops administrative rows on access loss without repeating reads for unchanged runner IDs', async () => {
  const { hosts, runner, session, show, transport } = await setup()
  const access = vi.spyOn(transport.enterprise(), 'access').mockResolvedValue({ role: 'admin', capabilities: ['hosts.read'] })
  await useAccessStore().load()
  const list = vi.spyOn(hosts, 'listCloudSessions').mockImplementation(async id => id ? [session] : [])
  const wrapper = show()
  await flushPromises()
  expect(list.mock.calls).toEqual([[], [runner.id]])
  expect(wrapper.text()).toContain(session.repositoryKey)
  await wrapper.setProps({ runners: [{ ...runner, name: 'Renamed' }] })
  expect(list).toHaveBeenCalledTimes(2)
  access.mockResolvedValue({ role: 'user', capabilities: [] })
  await useAccessStore().load({ force: true })
  await flushPromises()
  expect(wrapper.text()).not.toContain(session.repositoryKey)
  expect(list.mock.calls).toEqual([[], [runner.id], []])
})

it('refreshes clean runner settings and keeps conflicting drafts scoped to their server', async () => {
  const { runner } = await setup()
  const rows = shallowRef([runner])
  const scope = effectScope()
  const directory = scope.run(() => useRunnerDirectory(() => rows.value, vi.fn()))!
  const replace = async (image: string) => {
    rows.value = [{ ...runner, cloud: { ...runner.cloud!, image } }]
    await nextTick()
  }
  await replace('new')
  expect(directory.forms.value[runner.id]!.image).toBe('new')
  directory.forms.value[runner.id]!.image = 'draft'
  await replace('other')
  expect(directory.forms.value[runner.id]!.image).toBe('draft')
  expect(directory.conflicts.get(runner.id)?.image).toBe('other')
  directory.reload(runner.id)
  expect(directory.forms.value[runner.id]!.image).toBe('other')
  directory.forms.value[runner.id]!.image = 'private'
  useSessionStore().transport = markRaw(new MockTransport())
  expect(directory.forms.value[runner.id]).toBeUndefined()
  await replace('second')
  expect(directory.forms.value[runner.id]!.image).toBe('second')
  scope.stop()
})
