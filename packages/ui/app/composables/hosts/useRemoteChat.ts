import { ref, shallowRef } from 'vue'
import { useChatBotForm } from '~/composables/settings/useChatBotForm'
import type { useSettingsAction } from '~/composables/settings/useSettingsAction'
import type { ChatBotInput, ChatBotView, ChatIdentities, ChatIdentityView, ChatKind, ChatLink } from '~/lib/remote/types'

/**
 * Manage linked accounts and the personal Telegram bot independently of destination preferences.
 * @param run Report operation failures through the remote settings section's notice.
 * @returns The chat directory, link codes, bot editor and their actions.
 */
export function useRemoteChat(run: ReturnType<typeof useSettingsAction>['run']) {
  const remote = useRemoteStore()
  const directory = shallowRef<ChatIdentities>({ identities: [], providers: [], telegramBot: '', available: false })
  const links = ref<Partial<Record<ChatKind, ChatLink>>>({})
  const bot = shallowRef<ChatBotView>()
  const botForm = ref<Required<ChatBotInput>>({ botToken: '', enabled: true, delivery: 'auto' })
  const editor = ref<{ allowed?: boolean, open?: boolean }>({})
  let revision = 0

  function showBot(value: ChatBotView) {
    bot.value = value
    botForm.value = { enabled: value.enabled, delivery: value.delivery, botToken: '' }
  }

  async function loadDirectory() {
    const current = ++revision
    const result = await remote.identities()
    if (current === revision) directory.value = result
  }

  function change(action: () => Promise<unknown>) {
    return run(async () => {
      await action()
      await loadDirectory()
    })
  }

  const { pending, saved, save, remove } = useChatBotForm(change, async () => {
    const { botToken, enabled, delivery } = botForm.value
    showBot(await remote.putMyBot({ botToken: botToken.trim() || undefined, enabled, delivery }))
    editor.value.open = undefined
  }, async () => {
    await remote.deleteMyBot()
    bot.value = undefined
  })

  const chat = {
    save,
    remove,
    async load() {
      await loadDirectory()
      const mine = await remote.myBot().catch(() => undefined)
      editor.value.allowed = mine?.allowed
      if (mine?.bot) showBot(mine.bot)
    },
    newLink(provider: ChatKind, personalBot = false) {
      return run(async () => {
        links.value[provider] = await remote.startLink(provider, personalBot)
      })
    },
    unlink(identity: ChatIdentityView) {
      return change(() => remote.unlink(identity))
    }
  }

  return { directory, links, bot, botForm, editor, chat, pending, saved }
}
