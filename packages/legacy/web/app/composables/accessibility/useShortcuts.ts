// Global keyboard shortcuts (PLAN.md §4), where the browser lets us have them:
// ⌘J terminal · ⌘⇧B browser · ⌘⇧E files · ⌘; side chat · ⌘B sidebar · ⌘N new session · ⌘, settings ·
// Esc interrupts the running turn (when no card or menu takes it) · ⇧Tab cycles the permission mode · Ctrl+O verbose transcript.

import { onBeforeUnmount, onMounted } from 'vue'
import { hasKeyboardOverlay } from '~/lib/a11y/keyboard'

/** Bind workspace shortcuts for the lifetime of the current page. */
export function useShortcuts() {
  const store = useSessionStore()
  const { togglePane } = usePanes()
  const collapsed = useState('sidebar-collapsed', () => false)
  const settings = useSettingsModal()

  defineShortcuts({
    'meta_j': () => togglePane('terminal'),
    'meta_shift_b': () => togglePane('browser'),
    'meta_shift_e': () => togglePane('files'),
    'meta_;': () => {
      if (!store.current?.meta.unsupported.includes('side_chat')) togglePane('sidechat')
    },
    'meta_b': () => {
      collapsed.value = !collapsed.value
    },
    'meta_,': () => settings.open(),
    'meta_n': () => {
      navigateTo({ path: '/', query: { new: '1' } })
    },
    'ctrl_o': () => {
      if (!store.currentId) return
      const styles = useStylesStore()
      styles.setView(store.currentId, styles.view(store.currentId) === 'verbose' ? 'normal' : 'verbose')
    }
  })

  // defineShortcuts prevents default before invoking a handler, which also cancels
  // nested menus' Escape handling and the browser's backward focus traversal.
  function onSessionKey(event: KeyboardEvent) {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
    const cycle = event.key === 'Tab' && event.shiftKey
    const interrupt = event.key === 'Escape' && !event.shiftKey && !event.repeat
    if (!cycle && !interrupt) return
    if (settings.isOpen.value || hasKeyboardOverlay()) return
    const session = store.current
    if (!session || (interrupt && session.meta.status !== 'working')) return
    event.preventDefault()
    if (cycle) store.cycleMode(session.meta.id)
    else store.interrupt(session.meta.id)
  }

  onMounted(() => window.addEventListener('keydown', onSessionKey))
  onBeforeUnmount(() => window.removeEventListener('keydown', onSessionKey))
}
