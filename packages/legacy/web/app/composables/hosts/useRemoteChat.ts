import { ChatProvider, type StartChatLinkResponse } from '~/gen/harness/chat/v1/chat_pb'
import { CHAT_PROVIDER } from '~/lib/remote/types'
import { ref, shallowRef } from 'vue'
import { useChatBotForm } from '~/composables/settings/useChatBotForm'
import type { useSettingsAction } from '~/composables/settings/useSettingsAction'
import type { ChatBotInput, ChatBotView, ChatIdentities, ChatIdentityView, ChatKind } from '~/lib/remote/types'

/**
 * Manage linked accounts and the personal Telegram bot independently of destination preferences.
 * @param run Report operation failures through the remote settings section's notice.
 * @param current Whether this panel still belongs to the active server.
 * @returns The chat directory, link codes, bot editor and their actions.
 */
export function useRemoteChat(run: ReturnType<typeof useSettingsAction>['run'], current: () => boolean) {
  const remote = useRemoteStore()
  const directory = shallowRef<ChatIdentities>({ identities: [], providers: [], telegramBot: '', available: false })
  const links = ref<Partial<Record<ChatKind, StartChatLinkResponse>>>({})
  const bot = shallowRef<ChatBotView>()
  const botForm = ref<Required<ChatBotInput>>({ botToken: '', enabled: true, delivery: 'auto' })
  const editor = ref<{ allowed?: boolean, open?: boolean }>({})
  let revision = 0
  const requests = new Map<ChatKind, symbol>()

  function showBot(value: ChatBotView) {
    bot.value = value
    botForm.value = { enabled: value.enabled, delivery: value.delivery, botToken: '' }
  }

  function cancel() {
    editor.value.open = false
    if (bot.value) showBot(bot.value)
    else botForm.value = { botToken: '', enabled: true, delivery: 'auto' }
  }

  async function loadDirectory() {
    const request = ++revision
    const result = await remote.identities()
    if (current() && request === revision) directory.value = result
  }

  function change(action: () => Promise<unknown>) {
    return run(async () => {
      await action()
      if (!current()) return
      await loadDirectory()
    })
  }

  const { pending, saved, save, remove } = useChatBotForm(change, async () => {
    const { botToken, enabled, delivery } = botForm.value
    const result = await remote.putMyBot({ botToken: botToken.trim() || undefined, enabled, delivery })
    if (!current()) return
    showBot(result)
    editor.value.open = undefined
  }, async () => {
    await remote.deleteMyChatBot({ provider: ChatProvider.TELEGRAM })
    bot.value = undefined
    cancel()
  })

  const chat = {
    cancel, save,
    remove,
    async load() {
      await loadDirectory()
      if (!current()) return
      const mine = await remote.myBot().catch(() => undefined)
      if (!current()) return
      editor.value.allowed = mine?.allowed
      if (mine?.bot) showBot(mine.bot)
    },
    newLink(provider: ChatKind, personalBot = false) {
      return run(async () => {
        const request = Symbol()
        requests.set(provider, request)
        const link = await remote.startChatLink({ provider: CHAT_PROVIDER[provider], personalBot })
        if (current() && requests.get(provider) === request) links.value[provider] = link
      })
    },
    unlink({ provider, teamId, externalUserId }: ChatIdentityView) {
      return change(() => remote.unlinkChatIdentity({ provider: CHAT_PROVIDER[provider], teamId, externalUserId }))
    }
  }

  return { directory, links, bot, botForm, editor, chat, pending, saved }
}
