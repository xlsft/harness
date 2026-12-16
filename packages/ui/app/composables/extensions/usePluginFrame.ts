import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useOpenFile } from '~/composables/files/useFileCommands'
import type { SessionState } from '~/lib/session/types'
import type { PluginPaneDocVM } from '~/lib/plugins/types'
import { pluginPaneDocument, themeStyle, PLUGIN_UI_VERSION, type PaneRequest } from '~/lib/plugins/ui'
import { themeTokens } from '~/lib/visual'
import { usePluginPrompts } from './usePluginPrompts'
import { newUuid } from '~~/modules/platform/identity'

function resolveMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

class CallError extends Error {
  constructor(public code: string, message: string) {
    super(message)
  }
}

/**
 * Connect one sandboxed plugin frame to the client and its host controls.
 * @param session Resolve the session currently displayed by the pane.
 * @returns Document, frame binding, permission prompts and actions for the host view.
 */
export function usePluginFrame(session: () => SessionState) {
  const { open, refresh } = usePluginPane()
  const store = useExtensionsStore()
  const { theme } = useAppearance()
  const openFile = useOpenFile()

  const sid = computed<string>(() => session().meta.id)
  const current = computed(() => open.value[sid.value] ?? null)

  const frame = shallowRef<HTMLIFrameElement | null>(null)
  const page = shallowRef<{ doc: PluginPaneDocVM, nonce: string, srcdoc: string }>()
  const problem = ref<string>()
  const stopped = ref<boolean>(false)
  const networkLater = ref<boolean>(false)
  let loaded = false
  let revision = 0

  const granted = new Set<string>()
  const prompts = usePluginPrompts(grant)
  let sessionListener = false

  function retire() {
    // Frame request IDs restart at one. Retire pending work before waking denied calls.
    revision++
    granted.clear()
    prompts.retire()
    sessionListener = false
  }

  async function load() {
    page.value = undefined
    problem.value = undefined
    stopped.value = false
    networkLater.value = false
    loaded = false
    retire()
    const request = revision
    const pane = current.value
    if (!pane || !store.connected) return
    try {
      const doc = await store.getPane(pane.pluginId, pane.paneId, sid.value)
      if (request !== revision) return
      const nonce = newUuid()
      page.value = { doc, nonce, srcdoc: pluginPaneDocument(doc.html, nonce) }
    } catch (e) {
      if (request === revision) problem.value = resolveMessage(e)
    }
  }
  watch(() => [current.value?.pluginId, current.value?.paneId, sid.value], load, { immediate: true })

  function onLoad() {
    // A second load means navigation away from the approved document.
    if (!loaded) {
      loaded = true
      return
    }
    stopped.value = true
    retire()
  }

  function post(message: Record<string, unknown>, request = revision) {
    if (!page.value || stopped.value || request !== revision) return
    frame.value?.contentWindow?.postMessage({ harnessHost: PLUGIN_UI_VERSION, ...message }, '*')
  }

  async function grant(name: string) {
    if (!page.value || !current.value || stopped.value) return false
    const request = revision
    try {
      await store.setPluginUiGrant({ pluginId: current.value.pluginId, capability: name, granted: true, contentHash: page.value.doc.contentHash })
      if (request !== revision) return false
      refresh()
      return true
    } catch (cause) {
      if (request === revision) problem.value = resolveMessage(cause)
      return false
    }
  }

  async function allowNetwork() {
    const request = revision
    if (await grant('network') && request === revision) await load()
  }

  async function call(request: number, method: string, params: unknown, active: boolean): Promise<unknown> {
    const pane = current.value
    if (!pane) throw new CallError('closed', 'the pane is closed')
    // The frame's own word that a person just acted: a speed bump against a page that sends on its own, not a proof.
    if (method === 'session.prompt' && !active) throw new CallError('needs_user_action', 'session.prompt works right after a click or a key press in the pane')
    for (let attempt = 0; attempt < 2; attempt++) {
      const reply = await store.callUi(pane.pluginId, sid.value, method, JSON.stringify(params ?? {}))
      if (request !== revision) return
      if (reply.needsApproval) {
        const cap = reply.needsApproval
        const decision = !attempt && prompts.ask(cap)
        if (decision) {
          const allowed = await decision
          if (request !== revision) return
          if (allowed) continue
        }
        throw new CallError('denied', `${cap} was not allowed`)
      }
      granted.add(method)
      if (reply.openFile) openFile(reply.openFile)
      if (reply.theme) return themeTokens()
      return reply.resultJson ? JSON.parse(reply.resultJson) : null
    }
    throw new CallError('denied', `${method} was not allowed`)
  }

  async function onMessage({ data, source }: MessageEvent<PaneRequest>) {
    if (!page.value || stopped.value || !data || data.harnessPlugin !== page.value.nonce || source !== frame.value?.contentWindow) return
    if (data.subscribe === 'session') {
      sessionListener = true
      return
    }
    if (typeof data.id !== 'number' || typeof data.method !== 'string') return
    const id = data.id
    const request = revision
    if (data.v !== PLUGIN_UI_VERSION) {
      post({ id, error: { code: 'unsupported_version', message: `this app speaks version ${PLUGIN_UI_VERSION} of the message API` } })
      return
    }
    try {
      const result = await call(request, data.method, data.params, data.active === true)
      post({ id, result }, request)
    } catch (cause) {
      const code = cause instanceof CallError ? cause.code : 'failed'
      post({ id, error: { code, message: resolveMessage(cause) } }, request)
    }
  }
  onMounted(() => window.addEventListener('message', onMessage))
  onBeforeUnmount(() => {
    window.removeEventListener('message', onMessage)
    retire()
  })

  // The theme follows without a reload: its variables always, and its tokens for a page that read them.
  watch(theme, () => {
    post({ event: 'theme-vars', css: themeStyle() })
    if (granted.has('theme.read')) post({ event: 'theme', data: themeTokens() })
  })

  // A page that listens for the session hears of it when its title, model, mode or status change: the client answers each time.
  watch(() => {
    const { title, model, permissionMode, status } = session().meta
    return [title, model, permissionMode, status]
  }, async () => {
    const pane = current.value
    if (!sessionListener || !granted.has('session.read') || !pane) return
    const request = revision
    try {
      const reply = await store.callUi(pane.pluginId, sid.value, 'session.read', '{}')
      if (reply.resultJson) post({ event: 'session', data: JSON.parse(reply.resultJson) }, request)
    } catch { /* the next change tries again */ }
  })

  return { frame, page, current, capability: prompts.capability, problem, stopped, networkLater, load, onLoad, decide: prompts.decide, allowNetwork }
}
