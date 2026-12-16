import { createPinia, setActivePinia } from 'pinia'
import { markRaw } from 'vue'
import { expect, it, vi } from 'vitest'
import { useTrackerChoices } from '~/composables/issues/useTrackerChoices'
import { BoardScope, TrackerConnectionScope } from '~/lib/issues/types'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

it('shares the tracker catalog and keeps project and board choices independent', async () => {
  setActivePinia(createPinia())
  const client = markRaw(new MockTransport())
  useSessionStore().transport = client
  const api = client.issues()
  const local = await api.saveConnection(TrackerConnectionScope.DEVICE, { name: 'Local', baseUrl: 'https://local.example' })
  const disabled = await api.saveConnection(TrackerConnectionScope.ADMIN, { name: 'Old', baseUrl: 'https://old.example', enabled: false })
  const read = vi.spyOn(api, 'listConnections')
  const project = useTrackerChoices('project')
  const personal = useTrackerChoices(BoardScope.PERSONAL)
  const shared = useTrackerChoices(BoardScope.SHARED)
  await Promise.all([project.load(), personal.load(), shared.load()])
  expect(read).toHaveBeenCalledOnce()
  expect(project.options.value.map(option => option.value)).toEqual(['', 'tc_company', local.id])
  expect(project.options.value.at(-1)?.label).toBe('Local (this device)')
  expect(personal.options.value.map(option => option.value)).toContain(`${local.scope}:${local.id}`)
  expect(shared.options.value.map(option => option.value)).toEqual([`${disabled.scope}:tc_company`, `${disabled.scope}:${disabled.id}`])
  expect(personal.providers.value[0]?.queryExample).toBeTruthy()
})

it('round trips matching tracker IDs on a device and a server without crossing scopes', async () => {
  setActivePinia(createPinia())
  const client = markRaw(new MockTransport())
  useSessionStore().transport = client
  const api = client.issues()
  const catalog = await api.listConnections()
  const company = catalog.connections[0]!
  const local = { ...company, scope: TrackerConnectionScope.DEVICE, name: 'Device' }
  vi.spyOn(api, 'listConnections').mockResolvedValue({ ...catalog, connections: [company, local] })
  const project = useTrackerChoices('project')
  const board = useTrackerChoices(BoardScope.SHARED)
  await Promise.all([project.load(), board.load()])
  expect(project.options.value.slice(1).map(option => project.reference(option.value))).toEqual([
    { scope: company.scope, id: company.id }, { scope: local.scope, id: local.id }
  ])
  expect(board.reference(board.keyOf(local))).toBeUndefined()
  expect(board.reference()).toEqual({ scope: company.scope, id: company.id })
})
