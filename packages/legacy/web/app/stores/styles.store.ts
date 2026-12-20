import type { MessageInitShape } from '@bufbuild/protobuf'
import { defineStore } from 'pinia'
import { computed, shallowRef, watch } from 'vue'
import { Code, ConnectError } from '@connectrpc/connect'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { Scope } from '~/gen/harness/common/v1/scope_pb'
import { DocumentKind, SyncService, type Document, type PutDocumentRequest, type PutDocumentRequestSchema } from '~/gen/harness/sync/v1/sync_pb'
import { useSessionClient } from '~/lib/session/client'
import { createSharedRead } from '~/lib/sharedRead'
import { tt } from '~~/modules/locales/runtime'

/** Transcript modes available both to sessions and in settings. */
export const STYLE_VIEWS = ['normal', 'focus', 'thinking', 'verbose'] as const

/** Selected level of detail for a transcript. */
export type TranscriptView = typeof STYLE_VIEWS[number]

/** @returns Localized labels for the transcript picker. */
export function resolveViews() {
  return { normal: tt('Normal'), focus: tt('Focus'), thinking: tt('Thinking'), verbose: tt('Verbose') }
}

/** @returns Standard output presets available before opening a session. */
export function resolveBuiltins() {
  return [
    { value: 'default', label: tt('Default') },
    { value: 'proactive', label: tt('Proactive') },
    { value: 'concise', label: tt('Concise') },
    { value: 'explanatory', label: tt('Explanatory') },
    { value: 'learning', label: tt('Learning') }
  ]
}

/** Versioned synchronized presets, defaults and per-session presentation. */
export const useStylesStore = defineStore('styles', () => {
  const { client, session } = useSessionClient()
  const agent = () => client().rpc(AgentService)
  let revision = 0
  const documents = shallowRef<Document[]>([])
  const overrides = shallowRef<Map<string, TranscriptView>>(new Map())
  const presets = computed<Document[]>(() => documents.value.filter(d => d.kind === DocumentKind.OUTPUT_STYLE))

  const reads = createSharedRead(async () => {
    const request = ++revision
    const api = client().rpc(SyncService)
    const next: Document[] = []
    let pageToken = ''
    do {
      const page = await api.listChanges({ pageToken, kinds: [DocumentKind.SETTINGS, DocumentKind.OUTPUT_STYLE] })
      if (request !== revision) return
      for (const { change } of page.changes) {
        if (change.case === 'document' && [Scope.USER, Scope.ORG].includes(change.value.scope)) next.push(change.value)
      }
      pageToken = page.nextPageToken
    } while (pageToken)
    documents.value = next
  })

  function settings(scope: Scope) {
    const document = documents.value.find(d => d.scope === scope && d.kind === DocumentKind.SETTINGS && d.key === 'user')
    const values: Record<string, unknown> = document ? JSON.parse(document.content) : {}
    return { document, values }
  }

  async function put(request: MessageInitShape<typeof PutDocumentRequestSchema>) {
    const connection = session.connectionVersion
    const { result } = await sync().putDocument(request)
    if (connection !== session.connectionVersion) throw new ConnectError(tt('Not connected'), Code.Unavailable)
    if (result.case !== 'document') throw new ConnectError(tt('Settings changed. Reload and try again.'), Code.Aborted)
    reads.invalidate()
    revision++
    documents.value = [...documents.value.filter(d => d.id !== result.value.id), result.value]
  }

  function sync() {
    return client().rpc(SyncService)
  }

  const methods = {
    read: reads.read,
    preference(scope: Scope, key: 'outputStyle' | 'transcriptView') {
      const value = settings(scope).values[key]
      return typeof value === 'string' ? value : undefined
    },
    async saveDefault(scope: Scope, key: 'outputStyle' | 'transcriptView', value?: string) {
      const { document, values } = settings(scope)
      await put({
        ref: { scope, kind: DocumentKind.SETTINGS, key: 'user' },
        content: JSON.stringify({ ...values, [key]: value }),
        baseVersion: document?.version ?? 0n, targetRoles: document?.targetRoles, source: 'web'
      })
    },
    async save(request: PutDocumentRequest) {
      const name = request.ref?.key.trim().toLowerCase()
      if (!name || resolveBuiltins().some(item => item.value === name)
        || (!request.baseVersion && presets.value.some(d => d.key.toLowerCase() === name))) {
        throw new ConnectError(tt('Choose a unique style name.'), Code.AlreadyExists)
      }
      await put(request)
    },
    isDefault(document: Document) {
      return [Scope.ORG, Scope.USER].some(scope => methods.preference(scope, 'outputStyle')?.toLowerCase() === document.key.toLowerCase())
    },
    async remove(document: Document) {
      if (methods.isDefault(document)) throw new ConnectError(tt('Choose another default before deleting this style.'), Code.FailedPrecondition)
      if (!presets.value.some(d => d.id === document.id)) return
      const connection = session.connectionVersion
      const { result } = await sync().deleteDocument({ id: document.id, baseVersion: document.version })
      if (connection !== session.connectionVersion) throw new ConnectError(tt('Not connected'), Code.Unavailable)
      if (result.case !== 'tombstone') throw new ConnectError(tt('Settings changed. Reload and try again.'), Code.Aborted)
      reads.invalidate()
      revision++
      documents.value = documents.value.filter(d => d.id !== document.id)
    },
    hasOverride(id: string) {
      return overrides.value.has(id)
    },
    view(id: string): TranscriptView {
      const selected = overrides.value.get(id) ?? methods.preference(Scope.USER, 'transcriptView') ?? methods.preference(Scope.ORG, 'transcriptView')
      return STYLE_VIEWS.find(view => view === selected) ?? 'normal'
    },
    setView(id: string, view?: TranscriptView) {
      const next = new Map(overrides.value)
      if (view) next.set(id, view)
      else next.delete(id)
      overrides.value = next
    },
    async list(sessionId: string) {
      const source = agent()
      return session.whenOpen(sessionId, () => source.listOutputStyles({ sessionId }))
    },
    async apply(sessionId: string, style: string) {
      await agent().setOutputStyle({ sessionId, style })
    },
    async keepAwake(sessionId: string, enabled: boolean) {
      const source = agent()
      await session.whenOpen(sessionId, () => source.setKeepAwake({ sessionId, enabled }))
    }
  }

  watch(() => session.transport, () => {
    revision++
    reads.invalidate()
    documents.value = []
    overrides.value = new Map()
  }, { flush: 'sync' })
  return { presets, ...methods }
})
