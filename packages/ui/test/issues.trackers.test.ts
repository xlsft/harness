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
