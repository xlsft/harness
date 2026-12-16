import { useVcsChoices } from '~/composables/review/useVcsChoices'
import { create } from '@bufbuild/protobuf'
import { createRouterTransport } from '@connectrpc/connect'
import { describe, expect, it, vi } from 'vitest'
import { AgentService } from '../app/gen/harness/agent/v1/agent_pb'
import { GetUserAuthStatusResponse_State, ProviderType, UserConnectionSchema, VcsService } from '../app/gen/harness/vcs/v1/vcs_pb'
import { createPinia, setActivePinia } from 'pinia'
import { effectScope, markRaw } from 'vue'
import { createServiceResolver } from '~~/modules/rpc/runtime/client'
import { useVcsStore } from '~/stores/vcs.store'
import { useSessionStore } from '~/stores/session.store'
import { registerVcs } from '~~/test/fixtures/settings/vcs'
import { MockTransport } from '~~/test/fixtures/transport'

describe('Create PR on the mock client', () => {
  const pick = async (t: MockTransport) => (await t.listSessions()).find(s => !s.pullRequest && !s.remote && s.cwd)!

  it('drafts, then opens the PR, which shows on the session', async () => {
    const t = new MockTransport({ tick: 0 })
    const s = await pick(t)
    const draft = await t.draftPullRequest(s.id)
    expect(draft.title).toBeTruthy()
    expect(draft.provider).toBe('gh')
    expect(draft.drafted).toBe(true)
    const pr = await t.createPullRequest(s.id, { title: '  Keep this ', body: 'b', baseBranch: 'main', draft: true, monitor: true })
    expect(pr.existed).toBe(false)
    const info = (await t.listSessions()).find(x => x.id === s.id)!
    expect(info.pullRequest).toMatchObject({ number: pr.number, url: pr.url, title: 'Keep this', monitoring: true })
    // A second click finds the open one.
    expect((await t.createPullRequest(s.id, { title: 'x', body: '', baseBranch: 'main', draft: false, monitor: false })).existed).toBe(true)
  })

  it('needs a title, like the client', async () => {
    const t = new MockTransport({ tick: 0 })
    const s = await pick(t)
    await expect(t.createPullRequest(s.id, { title: '  ', body: '', baseBranch: 'main', draft: false, monitor: false })).rejects.toThrow(/failed_precondition/)
  })
})

function setup(transport: ReturnType<typeof createRouterTransport>) {
  const pinia = createPinia()
  useSessionStore(pinia).transport = markRaw(Object.assign(new MockTransport(), { rpc: createServiceResolver(transport) }))
  return useVcsStore(pinia)
}

it('connects and disconnects an account, and keeps connections to admins', async () => {
  const access = { admin: true }
  const api = setup(createRouterTransport(router => registerVcs(router, access)))
  const [account] = (await api.listUserConnections({})).connections
  expect(account!.state).toBe(GetUserAuthStatusResponse_State.NOT_CONNECTED)
  const { connectionId } = account!
  const { flowId } = await api.startUserAuth({ connectionId })
  expect((await api.getUserAuthStatus({ connectionId, flowId })).state).toBe(GetUserAuthStatusResponse_State.CONNECTED)
  expect((await api.listUserConnections({})).connections[0]).toMatchObject({ state: GetUserAuthStatusResponse_State.CONNECTED, canWrite: true, login: 'demo' })
  await api.revokeUserAuth({ connectionId })
  expect((await api.listUserConnections({})).connections[0]!.state).toBe(GetUserAuthStatusResponse_State.NOT_CONNECTED)
  const { connection } = await api.putConnection({ type: ProviderType.GITLAB, displayName: 'Lab', baseUrl: 'https://gitlab.example.com' })
  const { id } = connection!
  expect((await api.listConnections({})).connections.map(c => c.id)).toContain(id)
  await api.deleteConnection({ id })
  expect((await api.listConnections({})).connections.map(c => c.id)).not.toContain(id)
  access.admin = false
  await expect(api.listConnections({})).rejects.toThrow(/permission_denied/)
  await expect(api.putConnection({ baseUrl: 'x' })).rejects.toThrow(/permission_denied/)
})

describe('VCS over Connect', () => {
  const transport = () => createRouterTransport(({ service }) => {
    service(AgentService, {
      getVcsStatus: () => ({ clis: [{ name: 'gh', installed: true, version: 'gh 2', hosts: [{ host: 'github.com', login: 'me' }], loginCommand: 'gh auth login' }] })
    })
    service(VcsService, {
      listUserConnections: () => ({
        connections: [create(UserConnectionSchema, { connectionId: 'vcs_1', type: ProviderType.GITLAB, displayName: 'Lab', baseUrl: 'https://l', host: 'l', state: GetUserAuthStatusResponse_State.CONNECTED, login: 'me', canWrite: true })]
      }),
      getGitHubAppManifest: req => ({ manifestJson: `{"name":"${req.appName}"}`, postUrl: 'https://g/settings/apps/new?state=s', state: 's' }),
      putConnection: req => ({ connection: { id: 'vcs_2', type: req.type, displayName: req.displayName, baseUrl: req.baseUrl, healthy: true } })
    })
  })

  it('preserves account fields, CLI hosts and the original manifest JSON', async () => {
    const api = setup(transport())
    expect((await api.getVcsStatus({})).clis[0]).toMatchObject({ name: 'gh', installed: true, hosts: [{ host: 'github.com', login: 'me' }] })
    expect((await api.listUserConnections({})).connections[0]).toMatchObject({ connectionId: 'vcs_1', type: ProviderType.GITLAB, state: GetUserAuthStatusResponse_State.CONNECTED, login: 'me', canWrite: true })
    expect(await api.getGitHubAppManifest({ appName: 'bot' })).toMatchObject({ postUrl: 'https://g/settings/apps/new?state=s', manifestJson: '{"name":"bot"}', state: 's' })
    expect((await api.putConnection({ type: ProviderType.GITLAB, displayName: 'Lab', baseUrl: 'https://l', accessToken: 'write-only' })).connection).toMatchObject({ id: 'vcs_2', type: ProviderType.GITLAB, healthy: true })
  })

  it.each([GetUserAuthStatusResponse_State.PENDING, GetUserAuthStatusResponse_State.ERROR, GetUserAuthStatusResponse_State.NOT_CONNECTED, GetUserAuthStatusResponse_State.UNSPECIFIED])('retains auth state %i', async (state) => {
    const api = setup(createRouterTransport(router => router.rpc(VcsService.method.getUserAuthStatus, () => ({ state }))))
    expect((await api.getUserAuthStatus({})).state).toBe(state)
  })
})

it('shows generated connection labels and clears choices on a restricted server', async () => {
  const pinia = createPinia()
  setActivePinia(pinia)
  const session = useSessionStore(pinia)
  session.transport = markRaw(new MockTransport())
  const scope = effectScope()
  const choices = scope.run(useVcsChoices)!
  try {
    await vi.waitFor(() => expect(choices.value.vcs_connection_id).toEqual([
      { value: 'vcs_github', label: 'GitHub', hint: 'https://github.com' }
    ]))
    const restricted = createRouterTransport(router => registerVcs(router, { admin: false }))
    session.transport = markRaw(Object.assign(new MockTransport(), { rpc: createServiceResolver(restricted) }))
    await vi.waitFor(() => expect(choices.value.vcs_connection_id).toEqual([]))
  } finally {
    scope.stop()
    session.$dispose()
  }
})
