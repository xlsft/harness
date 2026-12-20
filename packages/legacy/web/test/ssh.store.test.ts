// @vitest-environment happy-dom
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { create } from '@bufbuild/protobuf'
import { ConnectCloudInstanceResponseSchema, ConnectSshHostResponseSchema, ListSshHostsResponseSchema, type ListSshHostsResponse, SshHostKeyStatus, SshConnectionSchema, ListSshConnectionsResponseSchema, SshHostService, type ListSshConnectionsResponse } from '~/gen/harness/agent/v1/ssh_hosts_pb'
import { readActiveHost, writeActiveHost } from '~/lib/ssh'
import { useSshStore } from '~/stores/ssh.store'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/test/fixtures/transport'

const saved = { hostId: 'one', name: 'One' }
const connection = create(SshConnectionSchema, { hostId: 'one', url: 'http://localhost' })
const online = create(ListSshConnectionsResponseSchema, { connections: [connection] })
const offline = create(ListSshConnectionsResponseSchema)

beforeEach(() => {
  setActivePinia(createPinia())
  writeActiveHost(saved)
})
afterEach(() => {
  useSshStore().$dispose()
  vi.useRealTimers()
  writeActiveHost(null)
})

it('continues using the local host directory after session traffic changes client', async () => {
  const local = new MockTransport().rpc(SshHostService)
  vi.spyOn(local, 'listSshConnections').mockResolvedValue(online)
  const ssh = useSshStore()
  ssh.attach(local)
  expect(await ssh.restore()).toEqual(connection)
  useSessionStore().transport = new MockTransport()
  expect(ssh.host).toEqual(saved)
  const entry = await ssh.save({ name: 'Another', destination: 'example.test', port: 0, identityFile: '' })
  expect((await local.listSshHosts({})).hosts).toEqual([entry])
  expect(ssh.hosts).toEqual([entry])
})

it('ignores late tunnel discovery after replacing the local API', async () => {
  const local = new MockTransport().rpc(SshHostService)
  const pending = Promise.withResolvers<ListSshConnectionsResponse>()
  vi.spyOn(local, 'listSshConnections').mockReturnValue(pending.promise)
  const ssh = useSshStore()
  ssh.attach(local)
  const attempt = ssh.restore()
  ssh.attach(new MockTransport().rpc(SshHostService))
  pending.resolve(online)
  expect(await attempt).toBeUndefined()
  expect(ssh.host).toBeNull()
})

it('keeps the newest tunnel status when an older check answers last', async () => {
  const local = new MockTransport().rpc(SshHostService)
  const delayed = Promise.withResolvers<ListSshConnectionsResponse>()
  vi.spyOn(local, 'listSshConnections')
    .mockResolvedValueOnce(online)
    .mockReturnValueOnce(delayed.promise)
    .mockResolvedValueOnce(offline)
  const ssh = useSshStore()
  ssh.attach(local)
  await ssh.restore()
  const old = ssh.checkConnection()
  await ssh.checkConnection()
  expect(ssh.lost).toBe(true)
  delayed.resolve(online)
  await old
  expect(ssh.lost).toBe(true)
})

it('owns one health timer for an active host and stops it on replacement or disposal', async () => {
  vi.useFakeTimers()
  const local = new MockTransport().rpc(SshHostService)
  const list = vi.spyOn(local, 'listSshConnections').mockResolvedValue(online)
  const ssh = useSshStore()
  ssh.attach(local)
  await vi.advanceTimersByTimeAsync(5000)
  expect(list).not.toHaveBeenCalled()
  await ssh.restore()
  await vi.advanceTimersByTimeAsync(5000)
  expect(list).toHaveBeenCalledTimes(2)
  ssh.attach(local)
  await vi.advanceTimersByTimeAsync(5000)
  expect(list).toHaveBeenCalledTimes(2)
  await ssh.restore()
  ssh.$dispose()
  await vi.advanceTimersByTimeAsync(5000)
  expect(list).toHaveBeenCalledTimes(3)
})

it('refreshes shared hosts after saving and deleting and forwards the host key status', async () => {
  const ssh = useSshStore()
  ssh.attach(new MockTransport().rpc(SshHostService))
  const host = await ssh.save({ destination: 'me@box' })
  expect(ssh.hosts.map(item => item.destination)).toEqual(['me@box'])
  expect((await ssh.checkKey(host!.id, new AbortController().signal)).status).toBe(SshHostKeyStatus.UNKNOWN)
  await expect(ssh.connect(host!.id)).rejects.toThrow(/no SSH hosts/)
  await ssh.remove(host!.id)
  expect(ssh.hosts).toEqual([])
})

it('does not restore a deleted host from an earlier directory read', async () => {
  const local = new MockTransport().rpc(SshHostService)
  const ssh = useSshStore()
  ssh.attach(local)
  const host = await ssh.save({ destination: 'example.test' })
  const delayed = Promise.withResolvers<ListSshHostsResponse>()
  vi.spyOn(local, 'listSshHosts').mockReturnValueOnce(delayed.promise)
  const old = ssh.list()
  await ssh.remove(host!.id)
  delayed.resolve(create(ListSshHostsResponseSchema, { hosts: [host!] }))
  await old
  expect(ssh.hosts).toEqual([])
})

it('passes through progress but keeps the final tunnel credentials out of the dialog', async () => {
  const local = new MockTransport().rpc(SshHostService)
  const ssh = useSshStore()
  ssh.attach(local)
  const progress = create(ConnectSshHostResponseSchema, { stage: 'detect' })
  vi.spyOn(local, 'connectSshHost').mockImplementation(async function* () {
    yield progress
    yield create(ConnectSshHostResponseSchema, { stage: 'ready', connection: { hostId: 'one', token: 'private' } })
  })
  const show = vi.fn()
  expect(await ssh.connect('one', show)).toBe('one')
  expect(show).toHaveBeenCalledExactlyOnceWith(progress)
})

it('returns locally only after the active host is successfully removed', async () => {
  const local = new MockTransport().rpc(SshHostService)
  vi.spyOn(local, 'listSshConnections').mockResolvedValue(online)
  const remove = vi.spyOn(local, 'deleteSshHost').mockRejectedValueOnce(new Error('offline'))
  const ssh = useSshStore()
  ssh.attach(local)
  await ssh.restore()
  const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
  await expect(ssh.remove('one')).rejects.toThrow('offline')
  expect(readActiveHost()).toEqual(saved)
  expect(reload).not.toHaveBeenCalled()
  await ssh.remove('one')
  expect(remove).toHaveBeenCalledTimes(2)
  expect(readActiveHost()).toBeNull()
  expect(ssh.host).toBeNull()
  expect(reload).toHaveBeenCalledOnce()
  reload.mockRestore()
})

it.each(['missing', 'offline'])('keeps the target disconnected on %s tunnel discovery', async (status) => {
  const local = new MockTransport().rpc(SshHostService)
  const list = vi.spyOn(local, 'listSshConnections')
  if (status === 'missing') list.mockResolvedValue(offline)
  else list.mockRejectedValue(new Error('offline'))
  const ssh = useSshStore()
  ssh.attach(local)
  expect(await ssh.restore()).toBeUndefined()
  expect(ssh.unavailable).toBe(true)
  expect(ssh.lost).toBe(true)
  expect(ssh.host).toEqual(saved)
  expect(readActiveHost()).toEqual(saved)
})

it('marks failed polls lost even if an earlier poll succeeds later', async () => {
  const local = new MockTransport().rpc(SshHostService)
  const delayed = Promise.withResolvers<ListSshConnectionsResponse>()
  vi.spyOn(local, 'listSshConnections').mockResolvedValueOnce(online)
    .mockReturnValueOnce(delayed.promise).mockRejectedValueOnce(new Error('offline'))
  const ssh = useSshStore()
  ssh.attach(local)
  await ssh.restore()
  const previous = ssh.checkConnection()
  await ssh.checkConnection()
  delayed.resolve(online)
  await previous
  expect(ssh.lost).toBe(true)
})

it('requires the selected cloud tunnel identity and never restores a local fallback', async () => {
  const local = new MockTransport().rpc(SshHostService)
  const ssh = useSshStore()
  ssh.attach(local)
  const selected = { hostId: 'cloud:alpha', name: 'Alpha' }
  writeActiveHost(selected)
  const tunnel = create(SshConnectionSchema, { hostId: selected.hostId, url: 'http://localhost', token: 'ephemeral' })
  vi.spyOn(local, 'connectCloudInstance').mockImplementationOnce(async function* () {
    yield create(ConnectCloudInstanceResponseSchema, { connection: tunnel })
  }).mockImplementationOnce(async function* () {
    yield create(ConnectCloudInstanceResponseSchema, { connection })
  })
  await ssh.connectCloud('alpha')
  await expect(ssh.connectCloud('alpha')).rejects.toThrow()
  vi.spyOn(local, 'listSshConnections').mockResolvedValueOnce(create(ListSshConnectionsResponseSchema, { connections: [tunnel] }))
    .mockResolvedValueOnce(offline)
  expect(await ssh.restore()).toEqual(tunnel)
  ssh.attach(local)
  expect(await ssh.restore()).toBeUndefined()
  expect(ssh.unavailable).toBe(true)
  expect(ssh.host).toEqual(selected)
})
