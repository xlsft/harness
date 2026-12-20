import { Code, ConnectError } from '@connectrpc/connect'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { markRaw } from 'vue'
import { useSessionStore } from '~/stores/session.store'
import { useAccessStore } from '~/stores/access.store'
import { MockTransport } from '~~/test/fixtures/transport'
import type { Access, RoleView } from '~/lib/enterprise/types'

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

  it('uses only confirmed legacy admin access and retries failed discovery', async () => {
    const client = useSessionStore().transport!
    const access = useAccessStore()
    const read = vi.spyOn(client.enterprise(), 'access').mockRejectedValue(new ConnectError('older server', Code.Unimplemented))
    const admin = vi.spyOn(client.users(), 'isAdmin').mockResolvedValueOnce(true).mockRejectedValue(new Error('offline'))
    await access.load()
    expect(access.can('users.write')).toBe(true)
    await access.load({ force: true })
    expect(access.can('users.write')).toBe(false)
    expect(access.loaded).toBe(false)
    read.mockRejectedValueOnce(new ConnectError('denied', Code.PermissionDenied))
    await access.load()
    expect(read).toHaveBeenCalledTimes(3)
    expect(admin).toHaveBeenCalledTimes(2)
    expect(access.can('users.write')).toBe(false)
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

  it('cannot restore old grants or start an admin fallback when the same client reconnects', async () => {
    const session = useSessionStore()
    const access = useAccessStore()
    const client = session.transport!
    const read = vi.spyOn(client.enterprise(), 'access')
    const fallback = vi.spyOn(client.users(), 'isAdmin')
    for (const failed of [false, true]) {
      const delayed = Promise.withResolvers<Access>()
      read.mockReturnValueOnce(delayed.promise)
      const pending = access.load({ force: true })
      session.transport = null
      session.transport = client
      read.mockResolvedValueOnce({ role: 'user', capabilities: [] })
      await access.load()
      if (failed) delayed.reject(new Error('Old server'))
      else delayed.resolve({ role: 'admin', capabilities: ['users.write'] })
      await pending
      expect(access.can('users.write')).toBe(false)
      expect(fallback).not.toHaveBeenCalled()
    }
  })

  it('distinguishes the actual editor result from built-in selector fallbacks', async () => {
    const access = useAccessStore()
    const read = vi.spyOn(useSessionStore().transport!.enterprise(), 'listRoles')
    read.mockResolvedValueOnce([])
    expect(await access.refreshRoles()).toEqual([])
    expect(access.roles.map(role => role.id)).toContain('user')
    read.mockRejectedValueOnce(new Error('Unavailable'))
    await expect(access.refreshRoles()).rejects.toThrow('Unavailable')
    expect(access.roles.every(role => role.builtin)).toBe(true)
    read.mockRejectedValueOnce(new Error('Older server'))
    await expect(access.loadRoles({ force: true })).resolves.toBeUndefined()
    expect(access.rolesLoaded).toBe(true)
  })

  it('shares picker reads and ignores old results after a mutation or a server switch', async () => {
    const session = useSessionStore()
    const access = useAccessStore()
    const api = session.transport!.enterprise()
    const old = Promise.withResolvers<RoleView[]>()
    const read = vi.spyOn(api, 'listRoles').mockReturnValueOnce(old.promise)
    const selectors = Promise.all([access.loadRoles(), access.loadRoles()])
    expect(read).toHaveBeenCalledOnce()
    await api.createRole({ name: 'New', description: '', permissions: [] })
    const rows = await access.refreshRoles()
    old.resolve([])
    await selectors
    expect(access.roles).toEqual(rows)
    expect(access.roles.some(role => role.name === 'New')).toBe(true)
    const stale = Promise.withResolvers<RoleView[]>()
    read.mockReturnValueOnce(stale.promise)
    const pending = access.refreshRoles()
    session.transport = markRaw(new MockTransport())
    stale.resolve(rows!)
    expect(await pending).toBeUndefined()
    expect(access.rolesLoaded).toBe(false)
    expect(access.roles.every(role => role.builtin)).toBe(true)
  })
})
