import { computed, ref, shallowRef, watch, type Ref } from 'vue'
import { matchSlash, resolveSlashCommand } from '~/lib/session/slashCommands'
import type { ComposerMode, ComposerPreset, MenuOption } from '~/utils/composer'
import { resolveListIndex } from '~~/modules/ui/utils/navigation'

const COMPOSER_COMMAND_LIMIT = 8
type Menu = 'slash' | 'mention' | ''

/**
 * Coordinate inline completions, slash commands and mentions for one draft.
 * @param source Current command list, mention lookup and initial preview state.
 * @param field Editable models and focus controls owned by the message box.
 * @returns Visible suggestions, active row and handlers shared by pointer and keyboard selection.
 */
export function useComposerSuggestions(
  source: { textOnly?: boolean, commands: MenuOption[], suggest: (query: string) => Promise<MenuOption[]>, preset?: ComposerPreset },
  field: { text: Ref<string>, mode: Ref<ComposerMode>, suggestion: Ref<string>, input: Ref<HTMLTextAreaElement | null>, focusEnd: () => void }
) {
  const { text, mode, suggestion, input, focusEnd } = field
  const initial = source.preset?.menu
  const preview = ref<Menu>(initial === 'slash' || initial === 'mention' ? initial : '')
  const menuIndex = ref<number>(0)
  const mentions = shallowRef<MenuOption[]>([])

  const hasText = computed<boolean>(() => !!text.value.trim())
  const showSuggestion = computed<boolean>(() => !!suggestion.value.trim() && !hasText.value && mode.value === 'normal')
  const token = computed<string>(() => text.value.match(/(?:^|\s)([/@]\S*)$/)?.[1] ?? '')
  const menu = computed<Menu>(() => {
    if ((source.textOnly && (!source.commands.length || !token.value.startsWith('/'))) || mode.value !== 'normal') return ''
    if (preview.value) return preview.value
    if (token.value.startsWith('@')) return 'mention'
    if ((token.value === '/' || resolveSlashCommand(token.value)) && text.value.trimStart() === token.value) return 'slash'
    return ''
  })
  const options = computed<MenuOption[]>(() => menu.value === 'slash'
    ? matchSlash(source.commands, token.value).slice(0, COMPOSER_COMMAND_LIMIT)
    : mentions.value)

  const methods = {
    pick(option: MenuOption) {
      preview.value = ''
      if (option.run) return option.run()
      if (menu.value === 'slash') text.value = option.label + ' '
      else {
        const name = /^(agent|mcp):/.test(option.key) ? option.label : option.key
        text.value = text.value.replace(/@\S*$/, `@${name} `)
      }
      input.value?.focus()
    },
    acceptSuggestion() {
      if (!showSuggestion.value) return false
      const el = input.value
      if (el && (el.selectionStart !== el.value.length || el.selectionEnd !== el.value.length)) return false
      text.value = suggestion.value
      suggestion.value = ''
      focusEnd()
      return true
    },
    handleKey({ key, shiftKey }: KeyboardEvent) {
      if ((key === 'Tab' || key === 'ArrowRight') && methods.acceptSuggestion()) return true
      if (key === 'Escape' && showSuggestion.value) {
        suggestion.value = ''
        return true
      }
      if (!menu.value) return false
      if (key === 'Escape') {
        preview.value = ''
        if (menu.value) text.value = text.value.replace(/[/@]\S*$/, '')
        return true
      }
      const selected = options.value[menuIndex.value]
      if (!selected) return false
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        menuIndex.value = resolveListIndex(key, menuIndex.value, options.value.length)!
        return true
      }
      if ((key === 'Enter' && !shiftKey) || key === 'Tab') {
        methods.pick(selected)
        return true
      }
      return false
    }
  }

  watch(options, (rows) => {
    if (menuIndex.value >= rows.length) menuIndex.value = 0
  })
  watch([menu, token, () => source.suggest], async ([kind, query, suggest], _, cleanup) => {
    menuIndex.value = 0
    mentions.value = []
    if (kind !== 'mention') return
    let active = true
    cleanup(() => {
      active = false
    })
    const found = await suggest(query.slice(1))
    if (active) mentions.value = found
  }, { immediate: true })

  return { hasText, showSuggestion, menu, menuIndex, options, ...methods }
}
