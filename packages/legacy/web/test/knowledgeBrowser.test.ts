import { Code, ConnectError } from '@connectrpc/connect'
import { create } from '@bufbuild/protobuf'
import { BrowseKnowledgeResponseSchema } from '~/gen/harness/agent/v1/trackers_pb'
import { createPinia, setActivePinia } from 'pinia'
import { effectScope, markRaw, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useKnowledgeBrowser } from '~/composables/knowledge/useKnowledgeBrowser'
import { Scope, type KnowledgeSource } from '~/lib/library/types'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/test/fixtures/transport'

afterEach(() => vi.useRealTimers())

function setup() {
  setActivePinia(createPinia())
  const session = useSessionStore()
  const scope = effectScope()
  const error = ref('')
  const browser = scope.run(() => useKnowledgeBrowser(error))!
  const client = markRaw(new MockTransport())
  session.transport = client
  return { ...browser, session, api: client.library(), scope, error }
}

it('returns to the root when a source disappears and clears the last page when none remain', async () => {
  const { api, browse, openChildren, directory, crumbs, loadSources, scope } = setup()
  await browse('tc_company')
  await openChildren(directory.value!.documents[0]!)
  expect(crumbs.value[0]?.id).toBe('HELP-A-1')
  const sources = await api.listSources()
  vi.spyOn(api, 'listSources').mockResolvedValueOnce(sources.slice(0, 1)).mockResolvedValueOnce([])
  const read = vi.spyOn(api, 'browseSource')
  await loadSources()
  expect(read).toHaveBeenCalledExactlyOnceWith('internal:org', '')
  expect(crumbs.value).toEqual([])
  await loadSources()
  expect(directory.value).toEqual(create(BrowseKnowledgeResponseSchema))
  expect(read).toHaveBeenCalledOnce()
  scope.stop()
})

it('keeps navigation during a source refresh without repeating the directory request', async () => {
  const { api, browse, loadSources, directory, scope } = setup()
  const sources = await api.listSources()
  const pending = Promise.withResolvers<KnowledgeSource[]>()
  vi.spyOn(api, 'listSources').mockReturnValueOnce(pending.promise)
  const read = vi.spyOn(api, 'browseSource')
  const refresh = loadSources()
  await browse('tc_company')
  pending.resolve(sources)
  await refresh
  expect(read).toHaveBeenCalledExactlyOnceWith('tc_company', '')
  expect(directory.value?.documents[0]?.title).toBe('Handbook')
  scope.stop()
})

it('discards source errors and directory results from a previous connection', async () => {
  const { session, api, browse, loadSources, directory, error, scope } = setup()
  const pending = Promise.withResolvers<KnowledgeSource[]>()
  vi.spyOn(api, 'listSources').mockReturnValueOnce(pending.promise)
  const refresh = loadSources()
  const folder = browse('tc_company')
  session.transport = null
  pending.reject(new Error('Offline'))
  await Promise.all([refresh, folder])
  expect(directory.value).toBeUndefined()
  expect(error.value).toBe('')
  scope.stop()
})

it('drops a delayed search after the page closes', async () => {
  vi.useFakeTimers()
  const { api, search, results, scope } = setup()
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof api.searchKnowledge>>>()
  const read = vi.spyOn(api, 'searchKnowledge').mockReturnValueOnce(pending.promise)
  search.value = 'hand'
  search.value = 'handbook'
  await vi.advanceTimersByTimeAsync(250)
  expect(read).toHaveBeenCalledExactlyOnceWith('handbook')
  scope.stop()
  pending.resolve({ hits: [], warnings: [] })
  await vi.advanceTimersByTimeAsync(0)
  expect(results.value).toBeUndefined()
})

it('refreshes the active query with the directory and retires any older search', async () => {
  vi.useFakeTimers()
  const { api, search, results, loadSources, scope } = setup()
  const stale = Promise.withResolvers<Awaited<ReturnType<typeof api.searchKnowledge>>>()
  const read = vi.spyOn(api, 'searchKnowledge').mockReturnValueOnce(stale.promise)
  search.value = 'Quarterly'
  await vi.advanceTimersByTimeAsync(250)
  const document = await api.createDocument({ scope: Scope.USER, title: 'Quarterly', content: 'Report' })
  await loadSources()
  await vi.advanceTimersByTimeAsync(250)
  stale.resolve({ hits: [], warnings: [] })
  await vi.advanceTimersByTimeAsync(0)
  expect(read).toHaveBeenCalledTimes(2)
  expect(results.value?.hits.map(hit => hit.documentId)).toEqual([document.id])
  await api.deleteDocument(document.id)
  await loadSources()
  await vi.advanceTimersByTimeAsync(250)
  expect(results.value?.hits).toEqual([])
  scope.stop()
})

it('derives document scope from the writable internal source and owns breadcrumb navigation', async () => {
  const { api, loadSources, browse, openParent, openChildren, directory, crumbs, defaultScope, canChooseScope, scope } = setup()
  await loadSources()
  const sources = await api.listSources()
  vi.spyOn(api, 'listSources').mockResolvedValueOnce(sources.map(source => ({ ...source, writable: true })))
  await loadSources()
  await browse('internal:org')
  expect(defaultScope.value).toBe(Scope.ORG)
  expect(canChooseScope.value).toBe(true)
  await browse('tc_company')
  expect(defaultScope.value).toBe(Scope.USER)
  await openChildren(directory.value!.documents[0]!)
  await openParent(0)
  expect(crumbs.value).toEqual([])
  expect(directory.value?.documents[0]?.title).toBe('Handbook')
  scope.stop()
})

it('clears the search notice on a different query without clearing directory failures', async () => {
  vi.useFakeTimers()
  const { api, browse, search, searchError, error, scope } = setup()
  await vi.advanceTimersByTimeAsync(0)
  vi.spyOn(api, 'browseSource').mockRejectedValueOnce(new ConnectError('Directory unavailable', Code.Unavailable))
  await browse('tc_company')
  vi.spyOn(api, 'searchKnowledge').mockRejectedValueOnce(new ConnectError('Search failed', Code.Unavailable))
  search.value = 'note'
  await vi.advanceTimersByTimeAsync(250)
  expect(searchError.value).toBe('Search failed')
  search.value = 'notes'
  expect(searchError.value).toBe('')
  expect(error.value).toBe('Directory unavailable')
  scope.stop()
})
