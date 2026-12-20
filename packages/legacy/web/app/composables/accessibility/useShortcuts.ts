// Global keyboard shortcuts (PLAN.md §4), where the browser lets us have them:
// ⌘J terminal · ⌘⇧B browser · ⌘⇧E files · ⌘; side chat · ⌘B sidebar · ⌘N new session · ⌘, settings ·
// Esc interrupts the running turn (when no card or menu takes it) · ⇧Tab cycles the permission mode · Ctrl+O verbose transcript.

import type { SessionState } from '~/lib/session/types'
import { onBeforeUnmount, onMounted } from 'vue'
import { hasKeyboardOverlay } from '~/lib/a11y/keyboard'

/** Bind workspace shortcuts for the lifetime of the current page.
 * @param options Browser commands when the workspace has no local device.
 */
export function useShortcuts(options?: { host?: { create: () => void, session: () => SessionState | undefined, interrupt: () => void } }) {
  const host = options?.host
  const store = useSessionStore()
  const { togglePane } = usePanes()
  const collapsed = useState('sidebar-collapsed', () => false)
  const settings = useSettingsModal()

  defineShortcuts({
    ...(!host && {
      'meta_j': () => togglePane('terminal'),
      'meta_shift_b': () => togglePane('browser'),
      'meta_shift_e': () => togglePane('files'),
      'meta_;': () => {
        if (!store.current?.meta.unsupported.includes('side_chat')) togglePane('sidechat')
      }
    }),
    'meta_b': () => {
      collapsed.value = !collapsed.value
    },
    'meta_,': () => settings.open(),
    'meta_n': () => {
      if (host) return host.create()
      navigateTo({ path: '/', query: { new: '1' } })
    },
    'ctrl_o': () => {
      const id = host ? host.session()?.meta.id : store.currentId
      if (!id) return
      const styles = useStylesStore()
      styles.setView(id, styles.view(id) === 'verbose' ? 'normal' : 'verbose')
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
    if (host && cycle) return
    const session = host ? host.session() : store.current
    if (!session || (interrupt && session.meta.status !== 'working')) return
    event.preventDefault()
    if (host) return host.interrupt()
    if (cycle) store.cycleMode(session.meta.id)
    else store.interrupt(session.meta.id)
  }

  onMounted(() => window.addEventListener('keydown', onSessionKey))
  onBeforeUnmount(() => window.removeEventListener('keydown', onSessionKey))
}
