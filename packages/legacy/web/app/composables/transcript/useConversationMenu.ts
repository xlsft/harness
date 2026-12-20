import { computed } from 'vue'
import { useQuoteRequests } from '~/composables/composer/useQuoteRequests'
import { useSessionTargets } from '~/composables/session/useSidebarMenu'
import { useSearch } from '~/composables/navigation/useSearch'
import { useAnnotationsStore } from '~/stores/annotations.store'
import { useStylesStore } from '~/stores/styles.store'
import type { Item } from '~/lib/context'
import type { SessionMeta } from '~/lib/session/types'

/**
 * @param session Current conversation, keyed by its mounted context menu.
 * @param bottom Jump to the newest visible entry.
 * @returns Selection and background commands for the active transcript.
 */
export function useConversationMenu(session: () => SessionMeta, bottom: () => void) {
  const annotations = useAnnotationsStore()
  const styles = useStylesStore()
  const { startSideChat } = useQuoteRequests()
  const { openSearch } = useSearch()
  const { exportTargets } = useSessionTargets(computed<string>(() => session().id), bottom)
  const append = useState<string>('composer-append', () => '')
  function toggle(): Item {
    const { id } = session()
    const expanded = styles.view(id) === 'verbose'
    return {
      label: expanded ? tt('Collapse tools') : tt('Expand tools'), icon: 'expand', kbd: 'ctrl+o',
      run: () => styles.setView(id, expanded ? 'normal' : 'verbose')
    }
  }
  return {
    toggle,
    selection(text: string) {
      const items: Item[] = []
      const { id, unsupported } = session()
      if (annotations.session === id) {
        items.push({
          label: tt('Quote'), icon: 'quote',
          run() {
            if (annotations.session === id) annotations.update([...annotations.notes, { quote: text, comment: '' }])
          }
        }, {
          label: tt('Ask agent'), icon: 'chat',
          run() {
            append.value = text.split('\n').map(line => '> ' + line).join('\n') + '\n\n'
          }
        })
      }
      if (!unsupported.includes('side_chat')) items.push({ label: tt('Start a side chat'), icon: 'comment', run: () => startSideChat(text) })
      return items
    },
    background(): Item[] {
      return [
        { label: tt('Scroll to the latest'), icon: 'down', run: bottom },
        toggle(),
        { label: tt('Search'), icon: 'search', kbd: 'meta+f', run: () => openSearch() },
        {
          label: tt('Export conversation'), icon: 'download', divider: true,
          children: exportTargets.value.map(({ label, run }) => ({ label, run, icon: 'download' }))
        }
      ]
    }
  }
}
