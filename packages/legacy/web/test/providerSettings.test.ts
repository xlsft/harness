import { createPinia } from 'pinia'
import { markRaw } from 'vue'
import { expect, it, vi } from 'vitest'
import { useClassifierStore } from '~/stores/classifier.store'
import { useSearchSettingsStore } from '~/stores/searchSettings.store'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/test/fixtures/transport'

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

it('serializes default and personal changes and rolls back only the refused patch', async () => {
  const { api, search, load } = setup()
  await load()
  const response = Promise.withResolvers<Awaited<ReturnType<typeof api.getSearch>>>()
  vi.spyOn(api, 'setSearchDefault').mockReturnValueOnce(response.promise)
  const personal = vi.spyOn(api, 'setMySearch').mockRejectedValueOnce(new Error('refused'))
  const first = search.setDefault('shared')
  const second = search.setMine('personal')
  expect(personal).not.toHaveBeenCalled()
  response.resolve({ ...await api.getSearch(), defaultProviderId: 'shared', effectiveProviderId: 'shared' })
  await Promise.all([first, second])
  expect(personal).toHaveBeenCalledWith('personal')
  expect(search.effectiveProviderId).toBe('shared')
  expect(search.error).toBe('refused')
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

it('does not restore administrative choices after a newer personal-only load', async () => {
  const { api, classifier } = setup()
  const defaults = await api.getClassifier()
  const delayed = Promise.withResolvers<typeof defaults>()
  vi.spyOn(api, 'getClassifier').mockReturnValueOnce(delayed.promise)
  const previous = classifier.load(true)
  await classifier.load(false)
  const personal = classifier.my
  delayed.resolve(defaults)
  await previous
  expect(classifier.settings).toBeNull()
  expect(classifier.my).toBe(personal)
})

it('ignores stale read failures after a successful refresh on the same server', async () => {
  const { api, classifier, search, load } = setup()
  const delayed = Promise.withResolvers<never>()
  vi.spyOn(api, 'getMyClassifier').mockReturnValueOnce(delayed.promise)
  vi.spyOn(api, 'getSearch').mockReturnValueOnce(delayed.promise)
  const previous = load()
  await load()
  delayed.reject(new Error('Old failure'))
  await previous
  expect(classifier.error).toBeUndefined()
  expect(search.error).toBeUndefined()
})

it('retains a personal choice saved after a refresh started', async () => {
  const { api, classifier } = setup()
  await classifier.load(false)
  const initial = await api.getMyClassifier()
  const delayed = Promise.withResolvers<typeof initial>()
  vi.spyOn(api, 'getMyClassifier').mockReturnValueOnce(delayed.promise)
  const previous = classifier.load(false)
  await classifier.setMine({ choice: 'none' })
  delayed.resolve(initial)
  await previous
  expect(classifier.my?.mine.choice).toBe('none')
})
