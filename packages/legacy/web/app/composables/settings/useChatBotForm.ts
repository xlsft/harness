import { ref } from 'vue'
import { useSettingsAction } from './useSettingsAction'

/** @returns A section notice cleared on each chat action, including retries. */
export function useChatActions() {
  const { error, run: execute } = useSettingsAction()

  function run(action: () => Promise<unknown>) {
    error.value = ''
    return execute(action)
  }

  return { error, run }
}

/**
 * Serialize bot writes through the editor's notice and refresh boundary.
 * @param run Report errors to the owning section.
 * @param save Submit the current credentials and adopt the accepted bot.
 * @param remove Delete the bot and refresh its owner.
 * @returns The shared action state and commands for one bot editor.
 */
export function useChatBotForm(
  run: ReturnType<typeof useSettingsAction>['run'],
  save: () => Promise<void>,
  remove: () => Promise<void>
) {
  const pending = ref<'save' | 'remove'>()
  const saved = ref<boolean>(false)

  async function change(action: 'save' | 'remove') {
    if (pending.value) return false
    pending.value = action
    saved.value = false
    try {
      const success = await run(action === 'save' ? save : remove)
      saved.value = success && action === 'save'
      return success
    } finally {
      pending.value = undefined
    }
  }

  return { pending, saved, save: () => change('save'), remove: () => change('remove') }
}
