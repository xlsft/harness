import { createPinia, setActivePinia } from 'pinia'
import { ref } from 'vue'
import { create } from '@bufbuild/protobuf'
import { expect, it, vi } from 'vitest'
import { PreviewLinkResponseSchema } from '~/gen/harness/agent/v1/agent_pb'
import { useLinksStore } from '~/stores/links.store'

const version = ref<number>(1)
const previewLink = vi.fn()
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => ({ get version() {
  return version.value
} }) }))
vi.mock('~/stores/library.store', () => ({ useLibraryStore: () => ({}) }))
vi.mock('~/lib/session/client', () => ({ useSessionClient: () => ({ client: () => ({ rpc: () => ({ previewLink }) }) }) }))

it('shares fragment reads, retries failures and cancels previews on reconnect', async () => {
  setActivePinia(createPinia())
  const links = useLinksStore()
  const url = new URL('https://example.org/docs#first')
  previewLink.mockResolvedValue(create(PreviewLinkResponseSchema, { title: 'Docs' }))
  await Promise.all([links.page(url, false), links.page(new URL('#next', url), false)])
  expect(previewLink).toHaveBeenCalledTimes(1)
  const [request, options] = previewLink.mock.calls[0]!
  expect(request.url).toBe('https://example.org/docs')
  expect(options.signal.aborted).toBe(false)
  version.value++
  expect(options.signal.aborted).toBe(true)
  previewLink.mockRejectedValueOnce(new Error('offline'))
  await expect(links.page(url, false)).rejects.toThrow('offline')
  expect((await links.page(url, false)).title).toBe('Docs')
  expect(previewLink).toHaveBeenCalledTimes(3)
})
