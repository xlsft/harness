import { createPinia } from 'pinia'
import { markRaw } from 'vue'
import { expect, it, vi } from 'vitest'
import { useClassifierStore } from '~/stores/classifier.store'
import { useSearchSettingsStore } from '~/stores/searchSettings.store'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'

function setup() {
  const pinia = createPinia()
  const session = useSessionStore(pinia)
  session.transport = markRaw(new MockTransport())
  const api = session.transport.providers()
  const classifier = useClassifierStore(pinia)
  const search = useSearchSettingsStore(pinia)
  const load = () => Promise.all([classifier.load(true), search.load()])
  return { session, api, classifier, search, load }
}

it('discards pending provider reads across disconnect and reconnect to the same client', async () => {
  const { session, classifier, search, load } = setup()
  const client = session.transport
  const pending = load()
  session.transport = null
  session.transport = client
  await pending
  expect(search.settings).toBeNull()
  expect(classifier.settings).toBeNull()
  expect(classifier.my).toBeNull()
})

it.each(['success', 'failure'])('ignores previous server saves after a %s', async (outcome) => {
  const { session, api, classifier, search, load } = setup()
  await load()
  const release = Promise.withResolvers<undefined>()
  vi.spyOn(api, 'setClassifier').mockImplementation(async (input) => {
    await release.promise
    return input
  })
  vi.spyOn(api, 'setMyClassifier').mockImplementation(async (mine) => {
    await release.promise
    return { ...await api.getMyClassifier(), mine }
  })
  vi.spyOn(api, 'setMySearch').mockImplementation(async (id) => {
    await release.promise
    return { ...await api.getSearch(), myProviderId: id }
  })
  const pending = Promise.all([classifier.setDefaultModel('old'), classifier.setMine({ choice: 'none' }), search.setMine('old')])
  session.transport = markRaw(new MockTransport())
  await load()
  const current = { defaults: classifier.settings, mine: classifier.my, search: search.settings }
  if (outcome === 'failure') release.reject(new Error('old failure'))
  else release.resolve(undefined)
  await pending
  expect(classifier.error).toBeUndefined()
  expect(search.error).toBeUndefined()
  expect(classifier.settings).toBe(current.defaults)
  expect(classifier.my).toBe(current.mine)
  expect(search.settings).toBe(current.search)
})

it('still rolls back optimistic edits and strips RPC prefixes for the active server', async () => {
  const { api, classifier, search, load } = setup()
  await load()
  const refused = new Error('[permission_denied] refused')
  vi.spyOn(api, 'setClassifier').mockRejectedValueOnce(refused)
  vi.spyOn(api, 'setSearchDefault').mockRejectedValueOnce(refused)
  const before = { model: classifier.settings?.llmModel, provider: search.effectiveProviderId }
  const pending = Promise.all([classifier.setDefaultModel('other'), search.setDefault('other')])
  expect(classifier.settings?.llmModel).toBe('other')
  expect(search.effectiveProviderId).toBe('other')
  await pending
  expect(classifier.settings?.llmModel).toBe(before.model)
  expect(classifier.my?.defaultLlmModel).toBe(before.model)
  expect(search.effectiveProviderId).toBe(before.provider)
  expect(classifier.error).toBe('refused')
  expect(search.error).toBe('refused')
})
