import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { markRaw } from 'vue'
import { useSessionStore } from '~/stores/session.store'
import { useAccountStore } from '~/stores/account.store'
import { MockTransport } from '~~/test/fixtures/transport'
import { create } from '@bufbuild/protobuf'
import { DeviceAuthService, DeviceSchema, GetMeResponseSchema, ListDevicesResponseSchema, User_Role, UserSchema, UserSource, type User } from '~/gen/harness/auth/v1/auth_pb'

describe('account profile', () => {
  let transport: MockTransport
  beforeEach(() => {
    setActivePinia(createPinia())
    transport = markRaw(new MockTransport())
    useSessionStore().transport = transport
  })

  it('retains generated messages, including custom roles and 64-bit avatar sizes', async () => {
    const service = transport.rpc(DeviceAuthService)
    const user = create(UserSchema, {
      id: 'usr_1', roleId: 'custom', role: User_Role.ADMIN, source: UserSource.LDAP,
      imageObject: { sha256: 'abc', size: 9007199254740993n }
    })
    const device = create(DeviceSchema, { id: 'dev_1', current: true })
    vi.spyOn(service, 'getMe').mockResolvedValue(create(GetMeResponseSchema, { user }))
    vi.spyOn(service, 'listDevices').mockResolvedValue(create(ListDevicesResponseSchema, { devices: [device] }))
    const account = useAccountStore()
    await account.load()
    expect(account.profile).toBe(user)
    expect((await account.devices())[0]).toBe(device)
  })

  it('keeps an absent user absent', async () => {
    vi.spyOn(transport.rpc(DeviceAuthService), 'getMe').mockResolvedValue(create(GetMeResponseSchema))
    const account = useAccountStore()
    await account.load()
    expect(account.profile).toBeUndefined()
  })

  it('shares concurrent profile loads and lets a forced refresh replace them', async () => {
    const account = useAccountStore()
    const api = transport.account()
    const before = await api.me()
    const delayed = Promise.withResolvers<User>()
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
    const delayed = Promise.withResolvers<User>()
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
    const edit = Promise.withResolvers<User>()
    const read = Promise.withResolvers<User>()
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
    expect(account.profile).toMatchObject({ image, name: 'Ada', role: User_Role.ADMIN, source: UserSource.LOCAL })
    await account.update({ image: '' })
    expect((await account.me()).user).toMatchObject({ name: 'Ada', image: '' })
    await account.changePassword('password-123', 'first-password')
    expect(await account.devices()).toHaveLength(3)
    await account.revokeDevice('dev_ws')
    expect((await account.devices()).map(device => device.id)).toEqual(['dev_this', 'dev_old'])
    await account.changePassword('first-password', 'second-password', true)
    expect((await account.devices()).map(device => device.id)).toEqual(['dev_this'])
  })
})
