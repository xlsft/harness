import type { SshApi, SshHostVM, SshKeyCheck, SshConnectionVM } from '~/lib/ssh'

// In memory, for the mock transport: hosts can be listed and saved, but there is nothing to connect to.
export class MockSshApi implements SshApi {
  private hosts: SshHostVM[] = []

  async list() {
    return [...this.hosts]
  }

  async save(host: Omit<SshHostVM, 'id'> & { id?: string }) {
    const h = { ...host, id: host.id || `ssh_${this.hosts.length + 1}` }
    this.hosts = [...this.hosts.filter(x => x.id !== h.id), h]
    return h
  }

  async remove(id: string) {
    this.hosts = this.hosts.filter(x => x.id !== id)
  }

  async checkKey(): Promise<SshKeyCheck> {
    return { status: 'unknown', fingerprints: ['SHA256:mock-fingerprint (ED25519)'], fingerprint: 'SHA256:mock-fingerprint (ED25519)', error: '' }
  }

  async trustKey() {}
  async forgetKey() {}

  async connect(): Promise<SshConnectionVM> {
    throw new Error('The demo has no SSH hosts to connect to')
  }

  async disconnect() {}

  async connections() {
    return [] as SshConnectionVM[]
  }
}
