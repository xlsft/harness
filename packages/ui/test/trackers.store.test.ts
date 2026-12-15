// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { markRaw } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useConnectionCatalog } from '~/composables/settings/useConnectionCatalog'
import { useIssuesStore } from '~/stores/issues.store'
import { useSessionStore } from '~/stores/session.store'
import { useTrackersStore } from '~/stores/trackers.store'
import { useUsersStore } from '~/stores/users.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

enableAutoUnmount(afterEach)
beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().transport = markRaw(new MockTransport())
  vi.stubGlobal('useTrackersStore', useTrackersStore)
  vi.stubGlobal('useUsersStore', useUsersStore)
})
afterEach(() => vi.unstubAllGlobals())

it('shares the issue editor read with settings and replaces it after a tracker change', async () => {
  const api = useSessionStore().transport!.issues()
  const original = await api.listConnections()
  const delayed = Promise.withResolvers<typeof original>()
  const read = vi.spyOn(api, 'listConnections').mockReturnValueOnce(delayed.promise)
  const editor = useIssuesStore().listConnections()
  const wrapper = mount({ setup: () => useConnectionCatalog('tracker'), template: '<div />' })
  expect(read).toHaveBeenCalledOnce()
  await wrapper.vm.toggle(original.connections[0]!)
  expect(read).toHaveBeenCalledTimes(2)
  expect(wrapper.vm.trackers.connections[0]!.enabled).toBe(false)
  delayed.resolve(original)
  await editor
  await flushPromises()
  expect(wrapper.vm.trackers.connections[0]!.enabled).toBe(false)
})

it('propagates a failed read to both callers and permits retry', async () => {
  const api = useSessionStore().transport!.issues()
  const read = vi.spyOn(api, 'listConnections').mockRejectedValueOnce(new Error('Offline'))
  const results = await Promise.allSettled([useIssuesStore().listConnections(), useTrackersStore().listConnections()])
  expect(results.map(result => result.status)).toEqual(['rejected', 'rejected'])
  expect(read).toHaveBeenCalledOnce()
  expect((await useTrackersStore().listConnections()).connections).toHaveLength(1)
  expect(read).toHaveBeenCalledTimes(2)
})

it('retires a pending tracker catalog before reconnecting to the same client', async () => {
  const session = useSessionStore()
  const client = session.transport!
  const api = client.issues()
  const delayed = Promise.withResolvers<Awaited<ReturnType<typeof api.listConnections>>>()
  const read = vi.spyOn(api, 'listConnections').mockReturnValueOnce(delayed.promise)
  const old = useTrackersStore().listConnections()
  session.transport = null
  session.transport = client
  const current = useIssuesStore().listConnections()
  delayed.resolve({ connections: [], providers: [] })
  await expect(old).rejects.toThrow('Not connected')
  expect((await current).connections).toHaveLength(1)
  expect(read).toHaveBeenCalledTimes(2)
})

it('shares knowledge discovery but starts a fresh read on refresh and rejects stale connections', async () => {
  const session = useSessionStore()
  const api = session.transport!.issues()
  const delayed = Promise.withResolvers<Awaited<ReturnType<typeof api.listKnowledgeConnections>>>()
  const read = vi.spyOn(api, 'listKnowledgeConnections').mockReturnValueOnce(delayed.promise)
  const first = useTrackersStore().listKnowledgeConnections()
  const wrapper = mount({ setup: () => useConnectionCatalog('knowledge'), template: '<div />' })
  expect(read).toHaveBeenCalledOnce()
  const replacement = Promise.withResolvers<Awaited<ReturnType<typeof api.listKnowledgeConnections>>>()
  read.mockReturnValueOnce(replacement.promise)
  const refreshing = wrapper.vm.refresh()
  expect(read).toHaveBeenCalledTimes(2)
  session.transport = null
  replacement.resolve({ connections: [], deviceProviders: [], companyProviders: [] })
  await refreshing
  delayed.resolve({ connections: [], deviceProviders: [], companyProviders: [] })
  await expect(first).rejects.toThrow('Not connected')
  await flushPromises()
  expect(wrapper.vm.error).toBe('')
})
