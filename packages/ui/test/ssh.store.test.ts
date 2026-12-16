// @vitest-environment happy-dom
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MockSshApi } from '~~/test/fixtures/settings/ssh'
import { writeActiveHost, type SshConnectionVM } from '~/lib/ssh'
import { useSshStore } from '~/stores/ssh.store'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/test/fixtures/transport'

const saved = { hostId: 'one', name: 'One' }
const connection: SshConnectionVM = { hostId: 'one', url: 'http://localhost', token: '', platform: '', email: '' }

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
  const local = new MockSshApi()
  vi.spyOn(local, 'connections').mockResolvedValue([connection])
  const ssh = useSshStore()
  ssh.attach(local)
  expect(await ssh.restore()).toEqual(connection)
  useSessionStore().transport = new MockTransport()
  expect(ssh.host).toEqual(saved)
  const entry = await ssh.save({ name: 'Another', destination: 'example.test', port: 0, identityFile: '' })
  expect(await local.list()).toEqual([entry])
  expect(await ssh.list()).toEqual([entry])
})

it('ignores late tunnel discovery after replacing the local API', async () => {
  const local = new MockSshApi()
  const pending = Promise.withResolvers<SshConnectionVM[]>()
  vi.spyOn(local, 'connections').mockReturnValue(pending.promise)
  const ssh = useSshStore()
  ssh.attach(local)
  const attempt = ssh.restore()
  ssh.attach(new MockSshApi())
  pending.resolve([connection])
  expect(await attempt).toBeUndefined()
  expect(ssh.host).toBeNull()
})

it('keeps the newest tunnel status when an older check answers last', async () => {
  const local = new MockSshApi()
  const delayed = Promise.withResolvers<SshConnectionVM[]>()
  vi.spyOn(local, 'connections')
    .mockResolvedValueOnce([connection])
    .mockReturnValueOnce(delayed.promise)
    .mockResolvedValueOnce([])
  const ssh = useSshStore()
  ssh.attach(local)
  await ssh.restore()
  const old = ssh.checkConnection()
  await ssh.checkConnection()
  expect(ssh.lost).toBe(true)
  delayed.resolve([connection])
  await old
  expect(ssh.lost).toBe(true)
})

it('owns one health timer for an active host and stops it on replacement or disposal', async () => {
  vi.useFakeTimers()
  const local = new MockSshApi()
  const list = vi.spyOn(local, 'connections').mockResolvedValue([connection])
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
