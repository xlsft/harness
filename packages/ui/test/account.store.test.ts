import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { markRaw } from 'vue'
import { useSessionStore } from '~/stores/session.store'
import { useAccountStore } from '~/stores/account.store'
import { MockTransport } from '~~/modules/rpc/runtime/mock'
import type { AccountProfile } from '~/lib/account/types'

describe('account profile', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useSessionStore().transport = markRaw(new MockTransport())
  })

  it('ignores a stale profile read after an edit succeeds', async () => {
    const account = useAccountStore()
    const api = useSessionStore().transport!.account()
    const before = await api.me()
    const delayed = Promise.withResolvers<AccountProfile>()
    vi.spyOn(api, 'me').mockReturnValueOnce(delayed.promise)
    const pending = account.load()
    await account.update({ name: 'Updated person' })
    delayed.resolve(before)
    await pending
    expect(account.profile?.name).toBe('Updated person')
  })

  it('drops cached profile data when the client changes', async () => {
    const account = useAccountStore()
    await account.load()
    expect(account.profile).toBeDefined()
    useSessionStore().transport = markRaw(new MockTransport())
    expect(account.profile).toBeUndefined()
  })
})
