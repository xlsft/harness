import { describeReaction } from '../../../../shared/reactions'
import { create } from '@bufbuild/protobuf'
import { defineStore } from 'pinia'
import { computed, ref, shallowRef, watch } from 'vue'
import { tt } from '~~/modules/locales/runtime'
import { newUuid } from '~~/modules/platform/identity'
import { GatewayService, RequestClass, type ListModelsResponse } from '~/gen/harness/llm/v1/gateway_pb'
import { messageContent, readAttachments, blockAttachments } from '~/lib/session/attachments'
import type { ComposerFile } from '~/utils/composer'
import { MessageSchema, Role, type Effort, type Usage, type Message } from '~/gen/harness/llm/v1/content_pb'
import { SyncService, type SessionMetadata, type TranscriptEntry, type Document } from '~/gen/harness/sync/v1/sync_pb'
import { ExportFormat, ExportSessionResponseSchema } from '~/gen/harness/agent/v1/library_pb'
import { createSessionState, sessionMeta, usageOf, textOf } from '~/lib/session/reducer'
import { createChatEntry, resolveChatMessage } from '~/lib/session/webTranscript'
import { errorText } from '~/lib/error'
import type { Server } from '~/gen/harness/mcp/v1/mcp_pb'
import { useIssuesStore } from '~/stores/issues.store'
import { useSessionClient } from '~/lib/session/client'

// Inline attachments share the four MiB transcript append limit with the reply.
const CHAT_ATTACHMENT_LIMIT = 2 * 1024 * 1024
// Keep transcript batches under the sync entry and request limits, including wire overhead.
const CHAT_BATCH_ENTRIES = 500
const CHAT_BATCH_BYTES = 3 * 1024 * 1024
const CHAT_FALLBACK_TOKENS = 4096

/** Sync folderless conversations and keep drafts scoped to the active connection. */
export const useWebChatStore = defineStore('webChat', () => {
  const { client, session } = useSessionClient()
  const catalog = shallowRef<ListModelsResponse>()
  const threads = ref<{ id: string, messages: Message[], reactions?: Record<string, string>, waiting?: { id: string, text: string, at: number, files: ComposerFile[] }[], priority?: string, turn?: AbortController, saving?: boolean, error?: string, started?: number, usage?: Record<number, Usage>, forkTitle?: string, issue?: string, connector?: Server, files?: ComposerFile[], effort?: Effort, draft?: string, model?: string, saved?: SessionMetadata, parent?: string, queue?: TranscriptEntry[], skill?: Document }[]>([])
  const state = ref<{ active?: string, completed?: string, loading?: boolean, reading?: boolean, historyError?: string, error?: string }>({})
  const active = computed<typeof threads.value[number] | undefined>(() => threads.value.find(item => item.id === state.value.active))
  const current = computed<ReturnType<typeof createSessionState> | undefined>(() => {
    const thread = active.value
    if (!thread) return
    const pending = !!thread.turn
    const model = thread.model ?? ''
    const view = createSessionState(thread.id, {
      ...(thread.saved?.info ? sessionMeta(thread.saved.info) : {}),
      noFolder: true, remote: false, status: pending ? 'working' : 'idle',
      model, unsupported: pending ? ['rewind', 'fork'] : ['rewind']
    })
    view.queue = thread.waiting?.map(({ id, text, at, files }) => ({ id, at, text: text || files.map(file => file.name).join(', ') })) ?? []
    view.turnStartedAt = thread.started ?? 0
    for (const [index, message] of thread.messages.entries()) {
      const text = textOf(message.content)
      if (message.role === Role.USER) {
        view.items.push({ kind: 'user', id: String(index), text, attachments: blockAttachments(message.content) })
        continue
      }
      const streaming = !!pending && index === thread.messages.length - 1
      view.items.push({ kind: 'assistant', id: 'answer-' + index, model, streaming, toolUseIds: [], blocks: [{ type: 'text', text }] })
      if (!streaming) view.items.push({
        kind: 'turn', reaction: thread.reactions?.[index], id: String(index), result: 'success', model, usage: usageOf(thread.usage?.[index]),
        costUsd: 0, durationMs: 0, errorMessage: ''
      })
    }
    return view
  })
  let read: AbortController | undefined
  let history: AbortController | undefined
  let transcript: AbortController | undefined

  const methods = {
    reset() {
      read?.abort()
      for (const thread of threads.value) thread.turn?.abort()
      transcript?.abort()
      history?.abort()
      threads.value = []
      catalog.value = undefined
      state.value = {}
    },
    async load() {
      read?.abort()
      const { signal } = read = new AbortController()
      state.value.loading = true
      state.value.error = undefined
      try {
        const result = await client().rpc(GatewayService).listModels({}, { signal })
        if (signal.aborted) return
        catalog.value = result
        if (!state.value.active) methods.start()
        for (const thread of threads.value) {
          if (!result.models.some(model => model.id === thread.model)) thread.model = methods.defaultModel()
        }
      } catch {
        if (!signal.aborted) state.value.error = tt('Could not load models. Try again.')
      } finally {
        if (!signal.aborted) state.value.loading = undefined
      }
    },
    defaultModel() {
      const models = catalog.value?.models
      return models?.find(model => model.id === catalog.value?.slots?.main)?.id ?? models?.[0]?.id
    },
    async recent() {
      history?.abort()
      const { signal } = history = new AbortController()
      const api = client().rpc(SyncService)
      state.value.historyError = undefined
      let pageToken = ''
      try {
        do {
          const result = await api.listSessions({ pageToken, pageSize: 200, includeArchived: true }, { signal })
          if (signal.aborted) return
          for (const saved of result.sessions) {
            const info = saved.info
            if (!info?.noFolder || threads.value.some(item => item.id === info.id)) continue
            const model = catalog.value?.models.find(item => item.id === info.model)?.id ?? methods.defaultModel()
            threads.value.push({ id: info.id, saved, messages: [], model })
          }
          pageToken = result.nextPageToken
        } while (pageToken)
      } catch (cause) {
        if (!signal.aborted) state.value.historyError = errorText(cause)
      }
    },
    async setFlag(id: string, key: 'unread' | 'pinned' | 'archived', value: boolean) {
      const thread = threads.value.find(item => item.id === id)
      if (!thread?.saved || thread.turn || thread.saving || thread.queue?.length) return
      const source = session.connectionVersion
      const result = await client().rpc(SyncService).upsertSession({
        session: { info: { id, [key]: value } }, updatePaths: ['info.' + key]
      })
      if (source !== session.connectionVersion || !result.session) return
      thread.saved = result.session
      if (key === 'archived' && value && state.value.active === id) methods.start()
    },
    async exportSession(id: string, format: ExportFormat) {
      const api = client().rpc(SyncService)
      const source = session.connectionVersion
      const json = format === ExportFormat.JSONL
      const lines: string[] = []
      let afterSeq = 0n
      for (;;) {
        const page = await api.getSessionTranscript({ sessionId: id, afterSeq })
        if (source !== session.connectionVersion) throw new Error(tt('Connection changed'))
        for (const entry of page.entries) {
          afterSeq = entry.seq
          if (json) lines.push(entry.entryJson)
          else {
            const message = resolveChatMessage(entry)
            if (message) lines.push('## ' + (message.role === Role.USER ? tt('You') : tt('Assistant')) + '\n\n' + (textOf(message.content) || tt('Attachment')))
          }
        }
        if (!page.hasMore || !page.entries.length) break
      }
      return create(ExportSessionResponseSchema, {
        name: id + (json ? '.jsonl' : '.md'),
        mediaType: json ? 'application/jsonl' : 'text/markdown',
        content: new TextEncoder().encode(lines.join(json ? '\n' : '\n\n') + '\n')
      })
    },
    async changeTitle(id: string, action: 'rename' | 'delete', value: string) {
      const thread = threads.value.find(item => item.id === id)
      if (!thread?.saved || thread.turn || thread.saving || thread.queue?.length) return
      const api = client().rpc(SyncService)
      const source = session.connectionVersion
      if (action === 'rename') {
        const result = await api.upsertSession({ session: { info: { id, title: value.trim() } }, updatePaths: ['info.title'] })
        if (source === session.connectionVersion && result.session) thread.saved = result.session
        return
      }
      if (thread.saved.info?.title !== value) return
      await api.deleteSession({ sessionId: id })
      if (source !== session.connectionVersion) return
      history?.abort()
      threads.value = threads.value.filter(item => item.id !== id)
      if (state.value.active === id) methods.start()
    },
    async save(id = state.value.active) {
      const thread = threads.value.find(item => item.id === id)
      if (!thread?.queue?.length || thread.saving) return
      const api = client().rpc(SyncService)
      const source = session.connectionVersion
      thread.saving = true
      try {
        if (!thread.saved) {
          const title = thread.forkTitle || textOf(thread.messages[0]!.content).slice(0, 120) || tt('Attachment')
          const result = await api.upsertSession({ session: { info: { id: thread.id, noFolder: true, title, model: thread.model } } })
          if (source !== session.connectionVersion) return
          thread.saved = result.session
        }
        const encoder = new TextEncoder()
        while (thread.queue.length) {
          let size = 0
          const entries: TranscriptEntry[] = []
          for (const entry of thread.queue) {
            size += encoder.encode(entry.entryJson).length
            if (entries.length && (size > CHAT_BATCH_BYTES || entries.length >= CHAT_BATCH_ENTRIES)) break
            entries.push(entry)
          }
          await api.appendSessionEvents({ sessionId: thread.id, entries })
          if (source !== session.connectionVersion) return
          thread.queue.splice(0, entries.length)
        }
        thread.queue = undefined
        if (thread.issue) {
          await useIssuesStore().linkSession(thread.issue, thread.id, '')
          thread.issue = undefined
        }
        if (source === session.connectionVersion) thread.error = undefined
      } catch (cause) {
        if (source === session.connectionVersion) thread.error = errorText(cause)
      } finally {
        if (source === session.connectionVersion) thread.saving = undefined
      }
    },
    start(issue?: string, draft?: string) {
      const id = newUuid()
      threads.value.unshift({ id, issue, draft, messages: [], model: methods.defaultModel() })
      methods.select(id)
    },
    async select(id: string) {
      transcript?.abort()
      state.value.reading = undefined
      state.value.active = id
      state.value.error = undefined
      const thread = threads.value.find(item => item.id === id)
      if (!thread?.saved || thread.queue?.length || thread.turn || thread.saving) return
      const { signal } = transcript = new AbortController()
      const api = client().rpc(SyncService)
      const messages: Message[] = []
      let afterSeq = 0n
      state.value.reading = true
      try {
        for (;;) {
          const page = await api.getSessionTranscript({ sessionId: id, afterSeq }, { signal })
          if (signal.aborted) return
          for (const entry of page.entries) {
            const message = resolveChatMessage(entry)
            if (message) messages.push(message)
            thread.parent = entry.uuid
            afterSeq = entry.seq
          }
          if (!page.hasMore || !page.entries.length) break
        }
        thread.messages = messages
      } catch (cause) {
        if (!signal.aborted) state.value.error = errorText(cause)
      } finally {
        if (!signal.aborted) state.value.reading = undefined
      }
    },
    skill(skill?: Document) {
      const thread = threads.value.find(item => item.id === state.value.active)
      if (thread && !active.value?.turn) thread.skill = skill
    },
    edit(change: { connector?: Server, draft?: string, model?: string, files?: ComposerFile[], effort?: Effort }) {
      const thread = threads.value.find(item => item.id === state.value.active)
      if (!thread || (thread.turn && (change.model || change.effort !== undefined || Object.hasOwn(change, 'connector')))) return
      if (change.model && change.model !== thread.model) thread.effort = undefined
      Object.assign(thread, change)
    },
    stop() {
      active.value?.turn?.abort()
    },
    async fork(index?: number, draft?: string, sourceId = state.value.active) {
      if (sourceId && sourceId !== state.value.active) await methods.select(sourceId)
      if (state.value.active !== sourceId) return
      const source = active.value
      if (!source || source.turn || state.value.reading || source.queue?.length || !source.messages.length || (index !== undefined && source.messages[index]?.role !== (draft === undefined ? Role.ASSISTANT : Role.USER))) return
      const id = newUuid()
      const messages = source.messages.slice(0, index === undefined ? undefined : index + (draft === undefined ? 1 : 0))
      let parent = ''
      const queue = messages.map((message) => {
        const entry = createChatEntry(id, parent, message)
        parent = entry.uuid
        return entry
      })
      const forkTitle = tt('Fork of {0}', [source.saved?.info?.title || textOf(source.messages[0]!.content) || tt('Attachment')]).slice(0, 120)
      threads.value.unshift({ id, draft, messages, parent, queue, forkTitle, model: source.model, effort: source.effort, skill: source.skill, connector: source.connector })
      await methods.select(id)
      await methods.save()
    },
    queued(id: string, action: 'cancel' | 'edit' | 'send') {
      const thread = active.value
      const waiting = thread?.waiting
      const index = waiting?.findIndex(item => item.id === id) ?? -1
      if (!thread || !waiting || index < 0) return
      if (action === 'send') {
        if (!thread.turn) return methods.send(undefined, thread.id, id)
        thread.priority = id
        thread.turn.abort()
        return
      }
      const [item] = waiting.splice(index, 1)
      if (action === 'edit' && item) {
        thread.draft = [item.text, thread.draft].filter(Boolean).join('\n')
        thread.files = [...item.files, ...(thread.files ?? [])]
      }
    },
    react(turn: string, emoji: string) {
      const thread = active.value
      if (!thread || thread.messages[Number(turn)]?.role !== Role.ASSISTANT || !describeReaction(emoji)) return
      thread.reactions ??= {}
      thread.reactions[turn] ??= emoji
    },
    async send(retryAt?: number, id = state.value.active, queuedId?: string) {
      const thread = threads.value.find(item => item.id === id)
      if (!thread || (!queuedId && (state.value.loading || state.value.reading))) return
      const queued = thread.waiting?.find(item => item.id === queuedId)
      if (queuedId && !queued) return
      const model = catalog.value?.models.find(item => item.id === thread?.model)
      if (!model || thread.queue?.length || thread.saving) return
      const retry = retryAt === undefined ? undefined : thread.messages.slice(0, retryAt).findLast(message => message.role === Role.USER)
      if (retryAt !== undefined && (!retry || thread.messages[retryAt]?.role !== Role.ASSISTANT)) return
      const text = queued?.text ?? thread.draft?.trim() ?? ''
      const files = retry ? [] : queued?.files ?? thread.files ?? []
      if (!retry && !text && !files.length) return
      if (files.reduce((sum, file) => sum + file.size, 0) > CHAT_ATTACHMENT_LIMIT) {
        thread.error = tt('Attach up to 2 MB per message.')
        return
      }
      if (thread.turn) {
        if (retry || queued) return
        thread.waiting ??= []
        thread.waiting.push({ id: newUuid(), text, at: Date.now(), files })
        thread.draft = undefined
        thread.files = undefined
        return
      }
      const { signal } = thread.turn = new AbortController()
      thread.error = undefined
      let content: Message['content']
      try {
        const attachments = files.length ? await readAttachments(files) : []
        signal.throwIfAborted()
        content = retry?.content ?? messageContent(text, attachments)
        if (content.some(({ block }) => (block.case === 'image' && !model.capabilities?.images) || (block.case === 'document' && !model.capabilities?.pdf))) {
          thread.error = tt('Choose a model that supports these attachments.')
          thread.turn = undefined
          return
        }
      } catch (cause) {
        if (thread.turn?.signal === signal) {
          thread.turn = undefined
          if (!signal.aborted) thread.error = errorText(cause)
        }
        return
      }
      if (queued) thread.waiting = thread.waiting?.filter(item => item.id !== queued.id)
      else if (!retry) {
        thread.draft = undefined
        thread.files = undefined
      }
      thread.started = Date.now()
      thread.messages.push(create(MessageSchema, { role: Role.USER, content }))
      const messages = thread.messages.map((message, index) => {
        const emoji = thread.reactions?.[index]
        const note = emoji && describeReaction(emoji)
        return note ? create(MessageSchema, { role: message.role, content: [...message.content, ...messageContent('<user_reaction>' + note + '</user_reaction>')] }) : message
      })
      thread.messages.push(create(MessageSchema, { role: Role.ASSISTANT }))
      const reply = thread.messages.at(-1)!
      let finished = false
      async function persist() {
        if (!thread || thread.turn?.signal !== signal) return
        const user = createChatEntry(thread.id, thread.parent ?? '', messages.at(-1)!)
        const assistant = createChatEntry(thread.id, user.uuid, reply)
        thread.parent = assistant.uuid
        thread.queue = [user, assistant]
        await methods.save(thread.id)
        if (!signal.aborted && thread.id === state.value.active && !thread.queue) state.value.completed = assistant.uuid
      }
      try {
        const stream = client().rpc(GatewayService).streamMessage({
          model: model.id,
          effort: thread.effort ?? model.capabilities?.defaultEffort,
          system: thread.skill ? [{ text: thread.skill.content }] : [],
          maxTokens: Number(model.maxOutputTokens) || CHAT_FALLBACK_TOKENS,
          metadata: { sessionId: thread.id, requestClass: RequestClass.MAIN },
          messages
        }, { signal, headers: { 'x-harness-turn': 'hosted', ...(thread.connector ? { 'x-harness-connector': thread.connector.id } : {}) } })
        for await (const { event } of stream) {
          signal.throwIfAborted()
          if (event.case === 'messageDelta' && event.value.usage) {
            thread.usage ??= {}
            thread.usage[thread.messages.length - 1] = event.value.usage
          }
          if (event.case === 'contentBlockStart' && event.value.block) reply.content[event.value.index] = event.value.block
          if (event.case === 'contentBlockDelta') {
            const { index, delta } = event.value
            const block = reply.content[index]?.block
            if (block?.case === 'text' && delta.case === 'text') block.value.text += delta.value
            if (block?.case === 'thinking' && delta.case === 'thinking') block.value.thinking += delta.value
            if (block?.case === 'thinking' && delta.case === 'signature') block.value.signature += delta.value
          }
          if (event.case === 'messageStop' && reply.content.some(({ block }) => block.case === 'text' && block.value.text)) {
            await persist()
            finished = true
            return
          }
        }
        throw new Error('Incomplete response')
      } catch {
        if (thread.turn?.signal !== signal) return
        if (signal.aborted && textOf(reply.content).trim() && threads.value.includes(thread)) {
          await persist()
          return
        }
        thread.messages.splice(-2)
        if (thread.usage) Reflect.deleteProperty(thread.usage, thread.messages.length + 1)
        if (!retry) {
          thread.draft = [text, thread.draft].filter(Boolean).join('\n')
          thread.files = [...files, ...(thread.files ?? [])]
        }
        if (!signal.aborted) thread.error = tt('The model could not finish its reply. Check your model and usage, then send again.')
      } finally {
        if (thread.turn?.signal === signal) {
          thread.turn = undefined
          const next = thread.priority ?? (finished ? thread.waiting?.[0]?.id : undefined)
          thread.priority = undefined
          if (next && !thread.queue && threads.value.includes(thread)) await methods.send(undefined, thread.id, next)
        }
      }
    }
  }
  watch(() => session.connectionVersion, methods.reset, { flush: 'sync' })
  return { active, current, catalog: catalog as Readonly<typeof catalog>, threads: threads as Readonly<typeof threads>, state: state as Readonly<typeof state>, ...methods }
})
