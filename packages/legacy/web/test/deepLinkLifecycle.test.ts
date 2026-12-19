import { flushPromises } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { startDeepLinks } from '~/composables/navigation/useDeepLinks'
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
