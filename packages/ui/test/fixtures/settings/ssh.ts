import { Code, ConnectError, type ConnectRouter } from '@connectrpc/connect'
import { SshHostKeyStatus, SshHostService, type SshHost } from '~/gen/harness/agent/v1/ssh_hosts_pb'

/**
 * Register a per-transport saved host directory with no live tunnels.
 * @param router In-memory test router.
 */
export function registerSsh(router: ConnectRouter) {
  const hosts = new Map<string, SshHost>()
  let sequence = 0
  router.service(SshHostService, {
    listSshHosts: () => ({ hosts: [...hosts.values()] }),
    saveSshHost({ host }) {
      if (!host) throw new Error('Host required')
      host.id ||= `ssh_${++sequence}`
      hosts.set(host.id, host)
      return { host }
    },
    deleteSshHost({ id }) {
      hosts.delete(id)
      return {}
    },
    checkSshHostKey: () => ({ status: SshHostKeyStatus.UNKNOWN, fingerprints: ['SHA256:mock-fingerprint (ED25519)'], fingerprint: 'SHA256:mock-fingerprint (ED25519)' }),
    trustSshHostKey: () => ({}),
    forgetSshHostKey: () => ({}),
    connectSshHost() {
      throw new ConnectError('The demo has no SSH hosts to connect to', Code.FailedPrecondition)
    },
    disconnectSshHost: () => ({}),
    listSshConnections: () => ({})
  })
}
