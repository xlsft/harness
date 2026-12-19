// harness:// links in the desktop app: the shell checks and queues them (src-tauri/src/deeplink.rs), this takes them once
// the UI is ready and goes where they say. A `new` link leaves its prompt as a draft in the new-session composer, where
// the user reads it and sends it, or not: a link never starts anything by itself.
import { deepLinkRoute, linkDraft, type LinkDraft } from '~/lib/deeplink'
import { isDesktop, onDeepLinks, takeDeepLinks } from '~~/modules/platform/desktop'

/** The draft the last `new` link left, until the new-session screen takes it. */
export const useLinkDraft = () => useState<LinkDraft | null>('link-draft', () => null)

/** @returns A disposer for the current desktop root, including a pending listener registration. */
export function startDeepLinks() {
  if (!isDesktop()) return
  let active = true
  let stop: (() => void) | undefined
  const draft = useLinkDraft()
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
    const d = linkDraft(link)
    if (d) draft.value = d
    await navigateTo(deepLinkRoute(link))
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
