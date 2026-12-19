import { flushPromises } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { startDeepLinks, useOpenDeepLink } from '~/composables/navigation/useDeepLinks'
import { onDeepLinks, takeDeepLinks } from '~~/modules/platform/desktop'

vi.mock('~~/modules/platform/desktop', () => ({
  isDesktop: () => true, onDeepLinks: vi.fn(), takeDeepLinks: vi.fn()
}))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

it('disposes a late registration and leaves startup links for the new root', async () => {
  const navigate = vi.fn()
  vi.stubGlobal('navigateTo', navigate)
  vi.stubGlobal('useState', () => ({ value: null }))
  vi.stubGlobal('useSessionStore', () => ({}))
  const first = Promise.withResolvers<() => void>()
  const stale = vi.fn()
  const current = vi.fn()
  vi.mocked(onDeepLinks).mockReturnValueOnce(first.promise).mockResolvedValueOnce(current)
  vi.mocked(takeDeepLinks).mockResolvedValueOnce([{ kind: 'session', id: 'new' }])
  startDeepLinks()?.()
  const stop = startDeepLinks()
  first.resolve(stale)
  await flushPromises()
  expect(stale).toHaveBeenCalledOnce()
  expect(takeDeepLinks).toHaveBeenCalledOnce()
  expect(navigate).toHaveBeenCalledExactlyOnceWith({ path: '/', query: { session: 'new' } })
  stop?.()
  expect(current).toHaveBeenCalledOnce()
})

it('routes a quote only to the editing session and preserves its pending draft', async () => {
  const navigate = vi.fn()
  const drafts = { editor: 'Existing', other: 'Other' }
  const draft = { value: null }
  vi.stubGlobal('navigateTo', navigate)
  vi.stubGlobal('useState', () => draft)
  vi.stubGlobal('useSessionStore', () => ({ sessions: { editor: {} }, drafts }))
  const open = useOpenDeepLink()
  await open({ kind: 'session', id: 'editor', prompt: '> v2' })
  expect(navigate).toHaveBeenCalledWith({ path: '/', query: { session: 'editor' } })
  expect(drafts).toEqual({ editor: 'Existing\n\n> v2', other: 'Other' })
  await open({ kind: 'session', id: 'missing', prompt: '> v1' })
  expect(draft.value).toMatchObject({ prompt: '> v1' })
  expect(navigate).toHaveBeenLastCalledWith({ path: '/', query: { new: '1' } })
})
