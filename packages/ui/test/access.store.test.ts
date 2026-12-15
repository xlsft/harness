import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { markRaw } from 'vue'
import { useSessionStore } from '~/stores/session.store'
import { useAccessStore } from '~/stores/access.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'
import type { Access } from '~/lib/enterprise/types'

describe('directory access', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useSessionStore().transport = markRaw(new MockTransport())
  })

  it('shares concurrent reads, caches the result and refreshes on demand', async () => {
    const access = useAccessStore()
    const read = vi.spyOn(useSessionStore().transport!.enterprise(), 'access')
    await Promise.all([access.load(), access.load()])
    await access.load()
    expect(read).toHaveBeenCalledTimes(1)
    await access.load({ force: true })
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('drops old permissions and ignores a stale response on reconnect', async () => {
    const session = useSessionStore()
    const access = useAccessStore()
    const delayed = Promise.withResolvers<Access>()
    const read = vi.spyOn(session.transport!.enterprise(), 'access')
    read.mockResolvedValueOnce({ role: 'admin', capabilities: ['users.write'] })
    await access.load()
    expect(access.can('users.write')).toBe(true)
    read.mockReturnValueOnce(delayed.promise)
    const pending = access.load({ force: true })
    session.transport = markRaw(new MockTransport())
    expect(access.can('users.write')).toBe(false)
    expect(access.loaded).toBe(false)
    delayed.resolve({ role: 'admin', capabilities: ['users.write'] })
    await pending
    expect(access.can('users.write')).toBe(false)
    expect(access.loaded).toBe(false)
  })
})
