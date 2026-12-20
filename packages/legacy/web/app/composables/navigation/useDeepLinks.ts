// harness:// links in the desktop app: the shell checks and queues them (src-tauri/src/deeplink.rs), this takes them once
// the UI is ready and goes where they say. A `new` link leaves its prompt as a draft in the new-session composer, where
// the user reads it and sends it, or not: a link never starts anything by itself.
import { mergeDraft } from '~/composables/composer/useComposerDraft'
import { deepLinkRoute, linkDraft, type DeepLink, type LinkDraft } from '~/lib/deeplink'
import { isDesktop, onDeepLinks, takeDeepLinks } from '~~/modules/platform/desktop'

/** The draft the last `new` link left, until the new-session screen takes it. */
export const useLinkDraft = () => useState<LinkDraft | null>('link-draft', () => null)

/** @returns A navigator that keeps drafts out of the URL and never starts a turn. */
export function useOpenDeepLink() {
  const draft = useLinkDraft()
  const sessions = useSessionStore()
  return async function open(link: DeepLink) {
    if (link.kind === 'session' && link.prompt) {
      if (!Object.hasOwn(sessions.sessions, link.id)) {
        // A session deleted or unavailable on this device must not target an unrelated chat.
        link = { kind: 'new', prompt: link.prompt, folder: '', folder_dropped: false }
      } else {
        sessions.drafts[link.id] = mergeDraft(sessions.drafts[link.id] ?? '', link.prompt)
      }
    }
    const pending = linkDraft(link)
    if (pending) draft.value = pending
    await navigateTo(deepLinkRoute(link))
  }
}

/** @returns A disposer for the current desktop root, including a pending listener registration. */
export function startDeepLinks() {
  if (!isDesktop()) return
  let active = true
  let stop: (() => void) | undefined
  const open = useOpenDeepLink()
  async function take() {
    if (!active) return
    let links
    try {
      links = await takeDeepLinks()
    } catch {
      return
    }
    // Several at once (rare): the last one decides where the UI ends up.
    const link = links.at(-1)
    if (!active || !link) return
    await open(link)
  }
  async function listen() {
    try {
      const unsubscribe = await onDeepLinks(() => void take())
      if (!active) return unsubscribe()
      stop = unsubscribe
    } catch {
      // Older shells can still supply the links queued during startup.
    }
    await take()
  }
  void listen()
  return () => {
    active = false
    stop?.()
  }
}
