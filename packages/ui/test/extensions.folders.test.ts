import { describe, expect, it, vi } from 'vitest'
import { isDesktop, pickFolder, revealInFolder } from '~~/modules/platform/desktop'
import { resolveExtensionFolderAction, useExtensionFolder } from '~/composables/extensions/useExtensionFolder'

vi.mock('~~/modules/platform/desktop', () => ({
  isDesktop: vi.fn(),
  pickFolder: vi.fn(),
  revealInFolder: vi.fn()
}))

describe('extension folders', () => {
  it('uses manual entry without offering native actions outside the desktop', async () => {
    vi.mocked(isDesktop).mockReturnValue(false)
    const enter = vi.fn()
    await useExtensionFolder('/repo', enter).openFolder()
    expect(enter).toHaveBeenCalledOnce()
    expect(pickFolder).not.toHaveBeenCalled()
    expect(resolveExtensionFolderAction('/plugin')).toBeUndefined()
  })

  it('keeps the project after cancellation and applies only a chosen path', async () => {
    vi.mocked(isDesktop).mockReturnValue(true)
    vi.mocked(pickFolder).mockResolvedValueOnce(null).mockResolvedValueOnce('/next')
    const enter = vi.fn()
    const { cwd, openFolder } = useExtensionFolder('/repo', enter)
    await openFolder()
    expect(pickFolder).toHaveBeenCalledWith('/repo')
    expect(cwd.value).toBe('/repo')
    await openFolder()
    expect(cwd.value).toBe('/next')
    expect(enter).not.toHaveBeenCalled()
  })

  it('reveals a known installation only on request', async () => {
    vi.mocked(isDesktop).mockReturnValue(true)
    expect(resolveExtensionFolderAction('')).toBeUndefined()
    const action = resolveExtensionFolderAction('/my plugin')
    expect(revealInFolder).not.toHaveBeenCalled()
    await action?.run()
    expect(revealInFolder).toHaveBeenCalledWith('/my plugin')
  })
})

it('keeps a manually changed project when a native dialog finishes late', async () => {
  const delayed = Promise.withResolvers<string>()
  vi.mocked(isDesktop).mockReturnValue(true)
  vi.mocked(pickFolder).mockReturnValueOnce(delayed.promise)
  const { cwd, openFolder } = useExtensionFolder('/first', vi.fn())
  const pending = openFolder()
  cwd.value = '/manual'
  delayed.resolve('/obsolete')
  await pending
  expect(cwd.value).toBe('/manual')
})
