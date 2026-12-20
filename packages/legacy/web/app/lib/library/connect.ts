// LibraryApi over the client: harness.library.v1 goes through its proxy to the server, memory, export and search are its
// own (LibraryService), all on the same connect transport and agent token.

import type { Transport } from '@connectrpc/connect'
import { getServiceClient } from '~~/modules/rpc/runtime/client'
import { LibraryService } from '~/gen/harness/agent/v1/library_pb'
import type { ArtifactVisibility } from '~/gen/harness/library/v1/artifacts_pb'
import { ArtifactService } from '~/gen/harness/library/v1/artifacts_pb'
import { KnowledgeService } from '~/gen/harness/library/v1/knowledge_pb'
import type { Scope, ArtifactFilter, LibraryApi } from './types'
import { isolatedArtifactBase } from './artifactUrl'

function need<T>(v: T | undefined, what: string): T {
  if (v === undefined) throw new Error(`the server returned no ${what}`)
  return v
}

export class ConnectLibraryApi implements LibraryApi {
  private artifacts
  private knowledge
  private local

  constructor(transport: Transport, private readonly baseUrl: string, private readonly serverOnly = false) {
    this.artifacts = getServiceClient(ArtifactService, transport)
    this.knowledge = getServiceClient(KnowledgeService, transport)
    this.local = getServiceClient(LibraryService, transport)
  }

  async listArtifacts(q: { filter: ArtifactFilter, query?: string, sessionId?: string }) {
    return (await this.artifacts.listArtifacts({ filter: q.filter, query: q.query ?? '', sessionId: q.sessionId ?? '', pageSize: 200 })).artifacts
  }

  async renameArtifact(id: string, title: string) {
    return need((await this.artifacts.updateArtifact({ id, title })).artifact, 'artifact')
  }

  async setArtifactAccess(id: string, visibility: ArtifactVisibility, indexable?: boolean) {
    return need((await this.artifacts.updateArtifact({ id, visibility, indexable })).artifact, 'artifact')
  }

  async setArtifactThumbnail(id: string, version: number, jpeg: Uint8Array) {
    return need((await this.artifacts.setArtifactThumbnail({ id, version, thumbnail: jpeg })).artifact, 'artifact')
  }

  async artifactUrl(id: string, opts: { version?: number, download?: boolean, thumbnail?: boolean } = {}) {
    if (this.serverOnly) {
      const query = new URLSearchParams()
      if (opts.version) query.set('version', String(opts.version))
      if (opts.download) query.set('download', '1')
      if (opts.thumbnail) query.set('thumbnail', '1')
      return `/api/artifacts/${encodeURIComponent(id)}/content?${query}`
    }
    const t = await this.local.createArtifactTicket({ artifactId: id })
    if (!t.available) return ''
    const q = new URLSearchParams({ ticket: t.ticket })
    if (opts.version) q.set('version', String(opts.version))
    if (opts.download) q.set('download', '1')
    if (opts.thumbnail) q.set('thumbnail', '1')
    // Only standalone Chromium pages need a separate storage origin. WebKit may not resolve *.localhost.
    const base = opts.thumbnail || opts.download || opts.version !== undefined
      ? new URL(this.baseUrl)
      : isolatedArtifactBase(this.baseUrl, id)
    const path = `${base.pathname.replace(/\/+$/, '')}/artifacts/${encodeURIComponent(id)}`
    return `${base.origin}${path}?${q}`
  }

  async createDocument(d: { scope: Scope, title: string, content: string, sourceName?: string }) {
    return need((await this.knowledge.createKnowledgeDocument({ scope: d.scope, title: d.title, content: d.content, sourceName: d.sourceName ?? '' })).document, 'document')
  }

  async updateDocument(id: string, patch: { title?: string, content?: string }) {
    return need((await this.knowledge.updateKnowledgeDocument({ id, title: patch.title, content: patch.content })).document, 'document')
  }

  async listMemory(folder = '') {
    return (await this.local.listAutoMemory({ folder })).projects
  }

  async saveMemory(projectKey: string, name: string, content: string) {
    return need((await this.local.saveAutoMemoryFile({ projectKey, name, content })).project, 'project')
  }

  async deleteMemory(projectKey: string, name: string) {
    return need((await this.local.deleteAutoMemoryFile({ projectKey, name })).project, 'project')
  }

  async searchTranscripts(query: string, limit = 30) {
    return (await this.local.searchTranscripts({ query, limit })).hits
  }
}
