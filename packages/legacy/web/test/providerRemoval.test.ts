import { create } from '@bufbuild/protobuf'
import { createPinia, setActivePinia } from 'pinia'
import { effectScope } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useConnectionStore } from '~/stores/connection.store'
import { useRecoveryStore } from '~/stores/recovery.store'
import { useModelRemoval, useProviderRemoval } from '~/composables/settings/useProviderRemoval'
import { ProviderScope, ProviderSchema } from '~/gen/harness/llm/v1/providers_pb'
import { providerView } from '~/lib/providers/connect'

afterEach(() => vi.unstubAllGlobals())

it.each(['delete', 'move/new'])('requires an explicit %s decision on a refreshed model list', async (choice) => {
  setActivePinia(createPinia())
  const source = providerView(create(ProviderSchema, {
    id: 'old', scope: ProviderScope.GLOBAL, enabled: true,
    models: [{ id: 'a', upstreamModel: 'alpha' }, { id: 'b', upstreamModel: 'beta' }]
  }))
  const target = { ...source, id: 'new', models: [] }
  const providers = [source, target, { ...target, id: 'private', scope: 'personal' }, { ...target, id: 'disabled', enabled: false }]
  const deleteProvider = vi.fn().mockRejectedValueOnce(new Error('Provider is used by model a')).mockResolvedValue({})
  vi.stubGlobal('useProvidersStore', () => ({ deleteProvider, list: async () => ({ providers, canManageGlobal: true }) }))
  vi.stubGlobal('useConnectionStore', useConnectionStore)
  const scope = effectScope()
  const remove = scope.run(() => useProviderRemoval(() => source))!
  const result = remove()
  const recovery = useRecoveryStore()
  await vi.waitFor(() => expect(recovery.active?.options?.map(row => row.value)).toEqual(['move/new', 'delete']))
  expect(recovery.active?.explanation).toContain('beta')
  await recovery.confirm()
  expect(deleteProvider).toHaveBeenCalledOnce()
  recovery.choice = choice
  await recovery.confirm()
  expect(await result).toBe(true)
  expect(deleteProvider).toHaveBeenLastCalledWith({
    id: 'old', confirmedModelIds: ['a', 'b'],
    resolution: choice === 'delete' ? { case: 'deleteModels', value: true } : { case: 'moveModelsTo', value: 'new' }
  })
  scope.stop()
})

it.each([true, false])('reconciles an uncertain removal with model present = %s', async (present) => {
  setActivePinia(createPinia())
  const source = providerView(create(ProviderSchema, {
    id: 'one', models: [{ id: 'model', upstreamModel: 'alpha' }]
  }))
  const removeModel = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({})
  const list = vi.fn(async () => ({ providers: present ? [source] : [] }))
  vi.stubGlobal('useProvidersStore', () => ({ removeModel, list }))
  vi.stubGlobal('useConnectionStore', useConnectionStore)
  const scope = effectScope()
  const remove = scope.run(() => useModelRemoval(() => source))!
  const result = remove('model')
  const recovery = useRecoveryStore()
  await vi.waitFor(() => expect(recovery.active?.destructive).toBe(true))
  expect(list).not.toHaveBeenCalled()
  await recovery.confirm()
  await result
  expect(list).toHaveBeenCalledOnce()
  expect(removeModel).toHaveBeenCalledTimes(present ? 2 : 1)
  scope.stop()
})
