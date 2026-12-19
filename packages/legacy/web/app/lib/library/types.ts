// LibraryApi: the screens over the user's artifacts and Knowledge (harness.library.v1 through the client's proxy, and the merged
// view of Knowledge's sources on the client), and memory, export and transcript search (harness.agent.v1.LibraryService). The
// server and the client decide what exists and who may see it; this only names things for the screens.

import { tt } from '~~/modules/locales/runtime'
import type { Artifact, ArtifactVersion } from '~/gen/harness/library/v1/artifacts_pb'
import type { KnowledgeDocument, KnowledgeHit, KnowledgeSource, KnowledgeWarning } from '~/gen/harness/library/v1/knowledge_pb'
import { KnowledgeSourceKind } from '~/gen/harness/library/v1/knowledge_pb'
import type { AutoMemoryProject, TranscriptHit } from '~/gen/harness/agent/v1/library_pb'
import { ArtifactKind, ArtifactVisibility, ListArtifactsRequest_Filter } from '~/gen/harness/library/v1/artifacts_pb'
import { ExportFormat } from '~/gen/harness/agent/v1/library_pb'
import { Scope } from '~/gen/harness/common/v1/scope_pb'
import type { IconName } from '~~/modules/ui/utils/icons'

export type { Artifact, ArtifactVersion, KnowledgeDocument, KnowledgeHit, KnowledgeSource, KnowledgeWarning, AutoMemoryProject, TranscriptHit }
export { ArtifactKind, ArtifactVisibility, ExportFormat, KnowledgeSourceKind, ListArtifactsRequest_Filter as ArtifactFilter, Scope }

export interface LibraryApi {
  listArtifacts(q: { filter: ListArtifactsRequest_Filter, query?: string, sessionId?: string }): Promise<Artifact[]>
  renameArtifact(id: string, title: string): Promise<Artifact>
  // Owner only: private (only you), shared (the organisation: everyone on this server), public (anyone the link
  // reaches). indexable lets search engines keep a public page.
  setArtifactAccess(id: string, visibility: ArtifactVisibility, indexable?: boolean): Promise<Artifact>
  // The catalog's screenshot of a version's page: a JPEG the server keeps for that version.
  setArtifactThumbnail(id: string, version: number, jpeg: Uint8Array): Promise<Artifact>
  // An address for a frame, image or link. It reads this artifact and nothing else; '' when there is no server.
  artifactUrl(id: string, opts?: { version?: number, download?: boolean, thumbnail?: boolean }): Promise<string>

  createDocument(d: { scope: Scope, title: string, content: string, sourceName?: string }): Promise<KnowledgeDocument>
  updateDocument(id: string, patch: { title?: string, content?: string }): Promise<KnowledgeDocument>

  listMemory(folder?: string): Promise<AutoMemoryProject[]>
  saveMemory(projectKey: string, name: string, content: string): Promise<AutoMemoryProject>
  deleteMemory(projectKey: string, name: string): Promise<AutoMemoryProject>

  searchTranscripts(query: string, limit?: number): Promise<TranscriptHit[]>
}

// How each kind of artifact looks on the screen.
export const ARTIFACT_VIEW: Record<ArtifactKind, { label: string, icon: IconName, tint: string, color: string }> = {
  [ArtifactKind.UNSPECIFIED]: { label: tt('File'), icon: 'file', tint: 'color-mix(in srgb, var(--color-muted) 10%, transparent)', color: 'var(--color-muted)' },
  [ArtifactKind.PAGE]: { label: tt('Page'), icon: 'page', tint: 'color-mix(in srgb, var(--color-accent) 10%, transparent)', color: 'var(--color-accent)' },
  [ArtifactKind.MARKDOWN]: { label: tt('Document'), icon: 'doc', tint: 'color-mix(in srgb, var(--color-ok) 10%, transparent)', color: 'var(--color-ok)' },
  [ArtifactKind.TEXT]: { label: tt('Text'), icon: 'file', tint: 'color-mix(in srgb, var(--color-muted) 10%, transparent)', color: 'var(--color-muted)' },
  [ArtifactKind.IMAGE]: { label: tt('Image'), icon: 'image', tint: 'color-mix(in srgb, var(--color-violet) 10%, transparent)', color: 'var(--color-violet)' },
  [ArtifactKind.PDF]: { label: 'PDF', icon: 'slides', tint: 'color-mix(in srgb, var(--color-bad) 10%, transparent)', color: 'var(--color-bad)' },
  [ArtifactKind.FILE]: { label: tt('File'), icon: 'file', tint: 'color-mix(in srgb, var(--color-muted) 10%, transparent)', color: 'var(--color-muted)' }
}

export function scopeLabel(s: Scope): string {
  return s === Scope.ORG ? 'Everyone' : 'Only you'
}

export function formatSize(n: bigint | number): string {
  const v = Number(n)
  if (v < 1024) return `${v} B`
  if (v < 1 << 20) return `${(v / 1024).toFixed(v < 10240 ? 1 : 0)} KB`
  return `${(v / (1 << 20)).toFixed(1)} MB`
}

// "2 min ago", "3 days ago", then the date: what a list needs to tell things apart.
export function timeAgo(iso: string, now = Date.now()): string {
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return ''
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  if (s < 30 * 86400) {
    const d = Math.floor(s / 86400)
    return d === 1 ? 'yesterday' : `${d} days ago`
  }
  return new Date(t).toLocaleDateString()
}

export { errorText } from '../error'
