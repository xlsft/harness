import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { markRaw } from 'vue'
import { useSessionStore } from '~/stores/session.store'
import { useAccountStore } from '~/stores/account.store'
import { MockTransport } from '~~/test/fixtures/transport'
import type { AccountProfile } from '~/lib/account/types'

describe('account profile', () => {
  let transport: MockTransport
  beforeEach(() => {
    setActivePinia(createPinia())
    transport = markRaw(new MockTransport())
    useSessionStore().transport = transport
  })

  it('shares concurrent profile loads and lets a forced refresh replace them', async () => {
    const account = useAccountStore()
    const api = transport.account()
    const before = await api.me()
    const delayed = Promise.withResolvers<AccountProfile>()
    const me = vi.spyOn(api, 'me').mockReturnValueOnce(delayed.promise).mockResolvedValue({ ...before, name: 'New' })
    const readers = [account.load(), account.load()]
    await account.load({ force: true })
    delayed.resolve(before)
    await Promise.all(readers)
    await account.load()
    expect(me).toHaveBeenCalledTimes(2)
    expect(account.profile?.name).toBe('New')
  })

  it('ignores a stale profile read after an edit succeeds', async () => {
    const account = useAccountStore()
    const api = transport.account()
    const before = await api.me()
    const delayed = Promise.withResolvers<AccountProfile>()
    vi.spyOn(api, 'me').mockReturnValueOnce(delayed.promise)
    const pending = account.load()
    await account.update({ name: 'Updated person' })
    delayed.resolve(before)
    await pending
    expect(account.profile?.name).toBe('Updated person')
  })

  it.each([true, false])('keeps a successful edit when a later profile read finishes first = %s', async (readFirst) => {
    const account = useAccountStore()
    const api = transport.account()
    const before = await api.me()
    const edit = Promise.withResolvers<AccountProfile>()
    const read = Promise.withResolvers<AccountProfile>()
    vi.spyOn(api, 'update').mockReturnValueOnce(edit.promise)
    vi.spyOn(api, 'me').mockReturnValueOnce(read.promise)
    const updating = account.update({ name: 'Edited' })
    const reopening = account.load({ cached: false })
    if (readFirst) {
      read.resolve(before)
      await reopening
    }
    edit.resolve({ ...before, name: 'Edited' })
    await updating
    read.resolve(before)
    await reopening
    expect(account.profile?.name).toBe('Edited')
  })

  it('drops cached profile data when the client changes', async () => {
    const account = useAccountStore()
    await account.load()
    expect(account.profile).toBeDefined()
    useSessionStore().transport = markRaw(new MockTransport())
    expect(account.profile).toBeUndefined()
  })

  it('preserves omitted profile fields, clears an empty avatar and forwards password revocation', async () => {
    const account = useAccountStore()
    const image = 'data:image/png;base64,AAAA'
    await account.update({ image })
    await account.update({ name: 'Ada' })
    expect(account.profile).toMatchObject({ image, name: 'Ada', role: 'admin', source: 'local' })
    await account.update({ image: '' })
    expect(await account.me()).toMatchObject({ name: 'Ada', image: '' })
    await account.changePassword('password-123', 'first-password')
    expect(await account.devices()).toHaveLength(3)
    await account.revokeDevice('dev_ws')
    expect((await account.devices()).map(device => device.id)).toEqual(['dev_this', 'dev_old'])
    await account.changePassword('first-password', 'second-password', true)
    expect((await account.devices()).map(device => device.id)).toEqual(['dev_this'])
  })
})
