import { useWebChatStore } from '~/stores/webChat.store'
import { useWebRelayStore } from '~/stores/webRelay.store'
import { computed, onBeforeUnmount, watch } from 'vue'
import { useCopyText } from '~/composables/platform/useCopyText'
import { errorText } from '~/lib/error'
import { readAttachment, type OutgoingAttachment } from '~/lib/session/attachments'
import { speakable } from '~/lib/speech/speakable'
import { rewindSession } from '~/lib/session/recovery'
import { newUuid } from '~~/modules/platform/identity'
import { resolveTurn, resolveVersions } from '~/lib/session/turn'
import type { SessionState, UserItem } from '~/lib/session/types'
import { tt } from '~~/modules/locales/runtime'

/**
 * Coordinate message operations and completed turns for one mounted transcript.
 * @param session The displayed conversation, which can change without a remount.
 * @param source Transport for session actions.
 * @returns Message commands, turn commands and current playback indicators.
 */
export function useTranscriptActions(session: () => SessionState, source?: 'chat' | 'relay') {
  const chat = source === 'chat' ? useWebChatStore() : undefined
  const relay = source === 'relay' ? useWebRelayStore() : undefined
  const store = useSessionStore()
  const route = useRoute()
  const toast = useToast()
  const copyText = useCopyText({ color: 'neutral' })
  const speech = useReadAloud()
  const automatic = useAutoReadAloud()
  const id = computed(() => session().meta.id)
  const lastTurn = computed(() => session().items.findLast(item => item.kind === 'turn'))

  async function run(title: string, operation: () => unknown) {
    try {
      await operation()
    } catch (cause) {
      toast.add({ title, description: errorText(cause), color: 'error' })
    }
  }

  async function sendPrompt(prompt: UserItem, send: (files?: OutgoingAttachment[]) => Promise<unknown>) {
    const source = id.value
    const version = store.connectionVersion
    if (!prompt.attachments.length) return send()
    const files: OutgoingAttachment[] = []
    for (const attachment of prompt.attachments) {
      const data = await readAttachment(attachment)
      if (version !== store.connectionVersion || id.value !== source) return
      const { name, mediaType, kind } = attachment
      files.push({ name, mediaType, data, kind: mediaType === 'text/plain' ? 'text' : kind })
    }
    await send(files)
  }

  const messages = {
    resend(prompt: UserItem) {
      const source = id.value
      return run(tt('Could not send the message'), () => sendPrompt(prompt, files => store.send(source, prompt.text, files)))
    },
    copy(text: string) {
      return copyText(text, tt('Message copied'))
    },
    rewind(messageId: string) {
      return run(tt('Could not rewind'), () => rewindSession(id.value, messageId))
    },
    fork(text: string, at?: string) {
      return run(tt('Could not fork'), async () => {
        if (chat && at !== undefined) return chat.fork(Number(at), text)
        if (source) return
        await store.fork(id.value, { at, draft: text })
        if (route.path !== '/') await navigateTo('/')
      })
    },
    cancel(messageId: string) {
      if (chat) return chat.queued(messageId, 'cancel')
      return run(tt('Could not cancel the message'), async () => {
        if (await store.removeQueued(id.value, messageId, true)) return
        toast.add({ title: tt('Already sent'), description: tt('The agent has already read this message.'), color: 'neutral' })
      })
    },
    sendNow(messageId: string) {
      if (chat) return chat.queued(messageId, 'send')
      return run(tt('Could not send the message'), () => store.sendNow(id.value, messageId))
    },
    edit(messageId: string) {
      if (chat) return chat.queued(messageId, 'edit')
      return run(tt('Could not edit the message'), () => store.editQueued(id.value, messageId))
    }
  }

  const versions = useState<Record<string, { retries: Record<string, string>, selected: Record<string, number> }>>('answer-versions', () => ({}))
  const scope = computed(() => JSON.stringify(['answer-versions', store.account?.server, store.userEmail, id.value, session().logId]))
  // Keep only delivery IDs and positions across reloads of this tab.
  watch(scope, (key) => {
    if (versions.value[key]) return
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null')
      if (saved?.retries && saved.selected) versions.value[key] = saved
    } catch {
      // Embedded clients can disable storage. The live transcript still works.
    }
  }, { immediate: true })
  watch(() => versions.value[scope.value], (state) => {
    if (!state) return
    try {
      sessionStorage.setItem(scope.value, JSON.stringify(state))
    } catch {
      // A full or unavailable storage area must not block retries.
    }
  }, { deep: true })
  const displayed = computed(() => {
    const state = versions.value[scope.value]
    return resolveVersions(session().items, state?.retries ?? {}, state?.selected ?? {})
  })
  const pending = new Set<string>()
  const turns = {
    displayed,
    isRetry(uuid: string) {
      return !!versions.value[scope.value]?.retries[uuid]
    },
    select(turnId: string, index: number) {
      const group = displayed.value.controls.get(turnId)
      if (!group || index < 0 || index >= group.count) return
      versions.value[scope.value]!.selected[group.root] = index
    },
    async react(turnId: string, emoji: string) {
      const turn = session().items.find(item => item.kind === 'turn' && item.id === turnId)
      const key = id.value + ':' + turnId
      if (turn?.kind !== 'turn' || turn.reaction || pending.has(key)) return
      pending.add(key)
      try {
        await run(tt('Could not send reaction'), () => chat ? chat.react(turnId, emoji) : store.react(id.value, turnId, emoji))
      } finally {
        pending.delete(key)
      }
    },
    copy(turnId: string) {
      return messages.copy(resolveTurn(session().items, turnId).answer)
    },
    fork(turnId: string) {
      if (chat) return chat.fork(Number(turnId))
      return messages.fork('', resolveTurn(session().items, turnId).forkBeforeId)
    },
    blocked(turnId: string) {
      if (chat) return !!(!!chat.active?.turn || chat.state.loading || chat.state.reading || chat.active?.queue?.length || !chat.active?.model)
      if (!relay) return false
      const prompt = resolveTurn(session().items, turnId).prompt
      return !relay.state.online || !!relay.state.pending || !prompt?.text || !!prompt.attachments.length
    },
    retry(turnId: string) {
      const { prompt } = resolveTurn(session().items, turnId)
      if (!prompt) return
      if (relay) return relay.command(prompt.text)
      const source = id.value
      return run(tt('Could not retry'), async () => {
        const footer = session().items.find(item => item.id === turnId)
        const root = displayed.value.controls.get(turnId)?.root ?? turnId
        const key = scope.value
        versions.value[key] ??= { retries: {}, selected: {} }
        const state = versions.value[key]!
        if (chat) {
          if (!chat.active) return
          const delivery = 'user:' + chat.active.messages.length
          state.retries[delivery] = root
          Reflect.deleteProperty(state.selected, root)
          await chat.send(Number(turnId))
          if (!session().items.some(item => item.kind === 'user' && 'user:' + item.id === delivery)) Reflect.deleteProperty(state.retries, delivery)
          return
        }
        const send = async (files?: OutgoingAttachment[]) => {
          if (footer?.kind !== 'turn') return files ? store.send(source, prompt.text, files) : store.send(source, prompt.text)
          const uuid = newUuid()
          state.retries[uuid] = root
          Reflect.deleteProperty(state.selected, root)
          try {
            await store.send(source, prompt.text, files, uuid)
          } catch (cause) {
            Reflect.deleteProperty(state.retries, uuid)
            throw cause
          }
        }
        await sendPrompt(prompt, send)
      })
    },
    tryAgain() {
      if (relay) return relay.command('Try again')
      return run(tt('Could not retry'), () => store.send(id.value, 'Try again'))
    },
    readHint(turnId: string) {
      if (speech.speaking.value === turnId || speech.loading.value === turnId) return
      if (!speakable(resolveTurn(session().items, turnId).answer)) return tt('No text to read aloud')
      if (!speech.available.value) return tt('No speech provider or browser voice is available')
    },
    read(turnId: string) {
      return speech.toggle(turnId, resolveTurn(session().items, turnId).answer)
    }
  }

  // Opening history must not speak a turn that was already complete.
  watch([id, lastTurn], ([current, turn], [previous, before]) => {
    if (current !== previous) return speech.stop()
    if (!automatic.value || turn?.kind !== 'turn' || turn.result !== 'success') return
    if (chat) {
      if (!chat.state.completed || chat.state.completed !== chat.active?.parent || before?.id === turn.id) return
    } else if (!before || before.id === turn.id) return
    const text = resolveTurn(session().items, turn.id).answer
    if (text.trim()) void speech.toggle(turn.id, text)
  })
  onBeforeUnmount(speech.stop)

  return { messages, turns, speaking: speech.speaking, speechLoading: speech.loading }
}
