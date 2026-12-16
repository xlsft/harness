import { create } from '@bufbuild/protobuf'
import { Code, ConnectError, type ConnectRouter } from '@connectrpc/connect'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { ConnectionSchema, GetUserAuthStatusResponse_State as State, ProviderType, VcsService } from '~/gen/harness/vcs/v1/vcs_pb'

/**
 * @param router In-memory router for one client.
 * @param access Mutable permission state for tests exercising a role change.
 */
export function registerVcs(router: ConnectRouter, access = { admin: true }) {
  const connections = new Map([['vcs_github', create(ConnectionSchema, {
    id: 'vcs_github', type: ProviderType.GITHUB, displayName: 'GitHub', baseUrl: 'https://github.com', healthy: true,
    installUrl: 'https://github.com/apps/demo/installations/new', webhooksOk: true
  })]])
  const accounts = new Set<string>()
  let sequence = 0

  function requireAdmin() {
    if (!access.admin) throw new ConnectError('Only admins can manage code host connections', Code.PermissionDenied)
  }

  router.rpc(AgentService.method.getVcsStatus, () => ({
    clis: [
      { name: 'gh', installed: true, version: 'gh version 2.80.0', hosts: [{ host: 'github.com', login: 'demo' }], loginCommand: 'gh auth login' },
      { name: 'glab', installed: true, version: 'glab 1.119.0', hosts: [{ host: 'gitlab.com', login: 'demo' }, { host: 'gitlab.example.com', problem: 'did not answer within 4.5s' }], loginCommand: 'glab auth login' }
    ]
  }))
  router.service(VcsService, {
    listUserConnections() {
      return {
        connections: [...connections.values()].map(({ id, type, displayName, baseUrl, installUrl }) => ({
          connectionId: id, type, displayName, baseUrl, host: new URL(baseUrl).host, installUrl,
          state: accounts.has(id) ? State.CONNECTED : State.NOT_CONNECTED,
          login: accounts.has(id) ? 'demo' : '', canWrite: accounts.has(id)
        }))
      }
    },
    startUserAuth({ connectionId }) {
      if (!connections.has(connectionId)) throw new ConnectError('Connection not found', Code.NotFound)
      accounts.add(connectionId)
      return { authorizationUrl: 'https://example.invalid/authorize', flowId: `flow-${++sequence}` }
    },
    getUserAuthStatus({ connectionId }) {
      return accounts.has(connectionId) ? { state: State.CONNECTED, login: 'demo' } : { state: State.NOT_CONNECTED }
    },
    revokeUserAuth({ connectionId }) {
      accounts.delete(connectionId)
      return {}
    },
    listConnections() {
      requireAdmin()
      return { connections: [...connections.values()] }
    },
    getGitHubAppManifest({ baseUrl, appName }) {
      requireAdmin()
      return { postUrl: `${baseUrl || 'https://github.com'}/settings/apps/new?state=demo`, manifestJson: JSON.stringify({ name: appName || 'harness' }) }
    },
    putConnection({ displayName, type, baseUrl }) {
      requireAdmin()
      if (!baseUrl) throw new ConnectError('base_url is required', Code.InvalidArgument)
      const connection = create(ConnectionSchema, { id: `vcs_${++sequence}`, type, displayName: displayName || 'GitLab', baseUrl, healthy: true })
      connections.set(connection.id, connection)
      return { connection }
    },
    deleteConnection({ id }) {
      requireAdmin()
      connections.delete(id)
      accounts.delete(id)
      return {}
    }
  })
}
