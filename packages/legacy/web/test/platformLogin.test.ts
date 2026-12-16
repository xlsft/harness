import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { expect, it, vi } from 'vitest'
import { login } from '~~/modules/platform/desktop'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }))

it('releases the login listener and preserves the shell failure when startup is rejected', async () => {
  const stop = vi.fn()
  const failure = new Error('Could not start the client')
  vi.mocked(listen).mockResolvedValueOnce(stop)
  vi.mocked(invoke).mockRejectedValueOnce(failure)

  await expect(login('https://server.test', vi.fn())).rejects.toBe(failure)
  expect(stop).toHaveBeenCalledOnce()
})

it('transfers listener cleanup to the caller after starting login', async () => {
  const stop = vi.fn()
  vi.mocked(listen).mockResolvedValueOnce(stop)
  vi.mocked(invoke).mockResolvedValueOnce(undefined)

  const release = await login('https://server.test', vi.fn())
  expect(stop).not.toHaveBeenCalled()
  release()
  expect(stop).toHaveBeenCalledOnce()
})
