import { createPinia, setActivePinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { create } from '@bufbuild/protobuf'
import { AgentService, CreateSessionResponseSchema } from '~/gen/harness/agent/v1/agent_pb'
import { CloudService } from '~/gen/harness/cloud/v1/cloud_pb'
import { ConnectTransport } from '~~/modules/rpc/runtime'
import { useCloudStore } from '~/stores/cloud.store'
import { useSessionStore } from '~/stores/session.store'
import { createCloudConnection } from '../fixtures/settings/cloudService'

it('replaces snapshots on connection changes and observes mutations through their operation IDs', async () => {
  setActivePinia(createPinia())
  const session = useSessionStore()
  const first = createCloudConnection('alpha')
  session.transport = first.source
  const cloud = useCloudStore()
  const stop = cloud.start()
  try {
    await vi.waitFor(() => expect(cloud.connected).toBe(true))
    expect(cloud.hosts[0]?.name).toBe('alpha')
    expect(cloud.engineName('gvisor')).toBe('gVisor')
    await cloud.loadTargets()
    expect(cloud.users.map(item => item.id)).toEqual(['a', 'b'])
    expect(cloud.groups[0]?.id).toBe('team')
    await cloud.update({ instanceId: 'alpha', revision: 'one', requestId: 'abc', changes: { limits: { vcpu: 2, ramGib: 4 } } })
    expect(first.calls.update).toHaveBeenCalledOnce()
    expect(first.calls.operation).toHaveBeenCalledWith('operation')
    const release = cloud.watchMetrics('alpha')
    await vi.waitFor(() => expect(cloud.samples.map(item => item.ramBytes)).toEqual([123n, 234n]))
    const second = createCloudConnection('beta', false)
    session.transport = second.source
    expect(cloud.samples).toEqual([])
    expect(cloud.instances).toEqual([])
    expect(cloud.users).toEqual([])
    release()
    await vi.waitFor(() => expect(cloud.instances[0]?.name).toBe('beta'))
    expect(second.calls.hosts).not.toHaveBeenCalled()
    expect(cloud.canCreate).toBe(false)
    session.transport = first.source
    await vi.waitFor(() => expect(cloud.hosts[0]?.name).toBe('alpha'))
    expect(cloud.canCreate).toBe(true)
  } finally {
    stop()
    expect(cloud.instances).toEqual([])
    cloud.$dispose()
    session.$dispose()
  }
})

it('creates only on the cloud agent and keeps browser and binding on the authenticated local client', async () => {
  const { source: local, calls } = createCloudConnection('alpha', false)
  const cloud = new ConnectTransport('http://127.0.0.1:4000', 'ticket', { instanceId: 'instance', local })
  const localCreate = vi.spyOn(local, 'createSession')
  const remote = vi.spyOn(cloud.rpc(AgentService), 'createSession')
    .mockResolvedValue(create(CreateSessionResponseSchema, { session: { id: 'remote' } }))
  expect(cloud.browser()).toBe(local.browser())
  expect(cloud.rpc(CloudService)).toBe(local.rpc(CloudService))
  expect((await cloud.createSession({ cwd: '/app' })).id).toBe('remote')
  expect(remote).toHaveBeenCalledOnce()
  expect(calls.bind).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'remote', instanceId: 'instance' }))
  vi.spyOn(local.rpc(CloudService), 'bindSession').mockRejectedValueOnce(new Error('denied'))
  await expect(cloud.createSession({ cwd: '/app' })).rejects.toThrow('denied')
  remote.mockRejectedValueOnce(new Error('tunnel lost'))
  await expect(cloud.createSession({ cwd: '/app' })).rejects.toThrow('tunnel lost')
  expect(localCreate).not.toHaveBeenCalled()
})

it('releases the dialog after admission, resumes pending work and reports setup failures', async () => {
  setActivePinia(createPinia())
  const session = useSessionStore()
  const first = createCloudConnection('alpha')
  session.transport = first.source
  const cloud = useCloudStore()
  let stop = cloud.start()
  try {
    await vi.waitFor(() => expect(cloud.connected).toBe(true))
    await cloud.create({ name: 'New' })
    expect(cloud.busy).toBe(false)
    expect(cloud.operations[0]).toMatchObject({ name: 'New', instanceId: 'new' })
    await vi.waitFor(() => expect(first.calls.operation).toHaveBeenCalledOnce())
    stop()
    stop = cloud.start()
    await vi.waitFor(() => expect(first.calls.operation).toHaveBeenCalledTimes(2))
    await cloud.prepareHost({ password: 'fixture-password', localRevision: 'rev' }, 'Atlas')
    expect(JSON.stringify(cloud.operations)).not.toContain('fixture-password')
    await vi.waitFor(() => expect(cloud.operations[1]?.error).toContain('SSH'))
    cloud.dismiss('setup')
    expect(cloud.operations).toHaveLength(1)
    session.transport = createCloudConnection('beta').source
    expect(cloud.operations).toEqual([])
  } finally {
    stop()
    cloud.$dispose()
  }
})

it('preloads a snapshot, keeps it across menu closes and invalidates it on server changes', async () => {
  setActivePinia(createPinia())
  const session = useSessionStore()
  session.transport = createCloudConnection('one').source
  const cloud = useCloudStore()
  const cancel = cloud.preloadEnvironments()
  await vi.waitFor(() => expect(cloud.environments?.[0]?.id).toBe('one'))
  const stop = cloud.start()
  expect(cloud.environments?.[0]?.id).toBe('one')
  await vi.waitFor(() => expect(cloud.connected).toBe(true))
  stop()
  expect(cloud.environments?.[0]?.id).toBe('one')
  session.transport = createCloudConnection('two').source
  expect(cloud.environments).toBeUndefined()
  cancel()
  cloud.$dispose()
})
