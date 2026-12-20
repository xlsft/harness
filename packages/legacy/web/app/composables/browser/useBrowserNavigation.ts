import { computed, ref, shallowRef, type Ref } from 'vue'
import type { BrowserConnection } from '~/lib/browser/connection'
import type { BrowserStateVM, BrowserTabVM } from '~/lib/browser/state'

function resolveDestination(input: string) {
  const value = input.trim()
  const hostPort = /^[a-z0-9.-]+:\d+(?:[/?#]|$)/i.test(value)
  if (!value || (!hostPort && /^[a-z][a-z0-9+.-]*:/i.test(value))) return value
  // Match browser.NormalizeURL for loopback names and IP literals.
  const host = value.split(/[/?#]/, 1)[0]!.replace(/:\d+$/, '').toLowerCase()
  if (host === 'localhost' || host.endsWith('.localhost') || /^\d+(?:\.\d+){3}$/.test(host) || /^\[[\da-f:]+\]$/.test(host)) return `http://${value}`
  if (/\s/.test(value) || (!hostPort && !value.includes('.'))) return `https://duckduckgo.com/?q=${encodeURIComponent(value)}`
  return `https://${value}`
}

/**
 * Own tab selection and the address draft for the latest browser snapshot.
 * @param connection Resolve the current socket for each command.
 * @param canvas Restore page focus after submitting an address.
 * @returns A snapshot receiver and the controls shared by the tab strip and toolbar.
 */
export function useBrowserNavigation(connection: () => BrowserConnection | null, canvas: Ref<HTMLCanvasElement | null>) {
  const state = shallowRef<BrowserStateVM | null>(null)
  const address = ref<string>('')
  const editing = ref<boolean>(false)
  const tabs = computed<BrowserTabVM[]>(() => state.value?.tabs ?? [])
  const tab = computed<BrowserTabVM | undefined>(() => tabs.value.find(t => t.id === state.value?.activeTabId) ?? tabs.value[0])
  const blank = computed<boolean>(() => !tab.value?.url || tab.value.url === 'about:blank')
  const takenOver = computed<boolean>(() => !!state.value?.takenOver)
  const realChrome = computed<boolean>(() => !!state.value?.realChrome)
  const recording = computed<boolean>(() => !!state.value?.recording)

  function accept(snapshot: BrowserStateVM | null) {
    const previous = tab.value?.id
    state.value = snapshot
    if (!snapshot) editing.value = false
    if (editing.value && previous === tab.value?.id) return
    address.value = blank.value ? '' : tab.value?.url ?? ''
  }

  function go() {
    const url = resolveDestination(address.value)
    if (!url) return
    connection()?.navigate(url)
    editing.value = false
    canvas.value?.focus()
  }

  const navigation = {
    toggleDevTools: () => connection()?.toggleDevTools(),
    newTab: (url?: string) => connection()?.newTab(url),
    switchTab: (id: string) => connection()?.switchTab(id),
    closeTab: (id: string) => connection()?.closeTab(id),
    back: () => connection()?.back(),
    forward: () => connection()?.forward(),
    reload: () => tab.value?.loading ? connection()?.stop() : connection()?.reload(),
    takeover: () => connection()?.takeover(!takenOver.value)
  }

  return { accept, controls: { state, tabs, tab, blank, address, editing, takenOver, realChrome, recording, navigation, go } }
}
