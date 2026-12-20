import { computed, nextTick, onScopeDispose, reactive, ref, shallowRef, watch } from 'vue'
import { quoteLine, useQuoteRequests } from '~/composables/composer/useQuoteRequests'
import { usePanes } from '~/composables/panes/usePanes'
import type { SessionState } from '~/lib/session/types'
import { sideChatDefaults } from '~/lib/sidechat/controller'
import { useConnectionStore } from '~/stores/connection.store'
import { useSideChatStore } from '~/stores/sideChat.store'
import { fitEffort, modelEfforts } from '~/utils/composer'

const SIDE_CHAT_QUOTE_LIMIT = 600

/**
 * @param session Main session shown beside the pane.
 * @returns Current tab controller, quote focus target, tab actions and composer choices.
 */
export function useSideChat(session: () => SessionState) {
  const store = useSessionStore()
  const chats = useSideChatStore()
  const connection = useConnectionStore()
  const { closePane } = usePanes()
  const { sideChat } = useQuoteRequests()
  const sideInput = ref<HTMLInputElement | null>(null)
  const remote = computed<boolean>(() => session().meta.remote)
  const sessionId = computed<string>(() => session().meta.id)

  function create(id: string) {
    const source = chats.create(id)
    return source ? reactive(source) : undefined
  }

  const ctl = shallowRef<ReturnType<typeof create>>()
  const chat = computed(() => ctl.value?.selected)
  const streaming = computed<boolean>(() => !!ctl.value?.streaming)
  const workspaceTabs = computed(() => (ctl.value?.chats ?? []).map(({ info }) => ({
    value: info.id, label: info.title
  })))
  const waitingDraft = ref<string>('')
  const inputText = computed({
    get: () => ctl.value?.inputText ?? waitingDraft.value,
    set: (text: string) => {
      if (ctl.value) ctl.value.inputText = text
      else waitingDraft.value = text
    }
  })

  function send() {
    if (inputText.value.trim() && !ctl.value?.creatingFirst) return ctl.value?.ask()
  }

  async function closeChat(id: string) {
    const current = ctl.value
    if (!current) return
    await current.close(id)
    if (current === ctl.value && !current.chats.length) closePane('sidechat')
  }

  onScopeDispose(() => {
    ctl.value?.dispose()
    ctl.value = undefined
  })

  watch([sessionId, remote, () => connection.version], ([id, elsewhere], previous) => {
    if (id !== previous[0] || elsewhere) waitingDraft.value = ''
    ctl.value = elsewhere ? undefined : create(id)
    if (!ctl.value) return
    ctl.value.inputText = waitingDraft.value
    waitingDraft.value = ''
    void ctl.value.load()
  }, { immediate: true, flush: 'sync' })

  watch([sideChat, () => ctl.value?.loading], async ([selection, loading]) => {
    const current = ctl.value
    if (!selection || !current || loading) return
    sideChat.value = ''
    const created = await current.newChat(quoteLine(selection, SIDE_CHAT_QUOTE_LIMIT))
    await nextTick()
    if (created && current === ctl.value && created === current.selected) sideInput.value?.focus()
  }, { immediate: true })

  const defaults = computed(() => sideChatDefaults(session().meta.model, store.effort[sessionId.value], store.models))
  const modelId = computed<string>(() => chat.value?.info.model || defaults.value.model)
  const model = computed(() => store.models.find(item => item.id === modelId.value))
  const efforts = computed(() => modelEfforts(model.value))
  const effort = computed(() => fitEffort(chat.value?.info.effort ?? defaults.value.effort ?? 'medium', efforts.value))

  return { ctl, chat, streaming, remote, workspaceTabs, sideInput, inputText, send, closeChat, modelId, model, efforts, effort }
}
