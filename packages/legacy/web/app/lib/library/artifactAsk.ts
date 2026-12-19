// The streamed browser reports top-level URLs. Keep draft text out of tab lists,
// history and logs. Keys live only in the current client and its trusted viewer.
const channels = new Map<string, Uint8Array<ArrayBuffer>>()
const ARTIFACT_CHANNEL_LIMIT = 64
const ARTIFACT_DRAFT_LIMIT = 6000
const ARTIFACT_FRAGMENT_LIMIT = 50000
const ARTIFACT_DRAFT_TTL = 15000
const consumed = new Set<string>()
const ARTIFACT_IV_BYTES = 12

/**
 * @param path Browser path on the active server.
 * @returns Whether the path addresses a current or legacy artifact viewer.
 */
export function isArtifactViewer(path: string) {
  return /\/(?:artifact\/art_[\w-]+|api\/artifacts\/art_[\w-]+\/view)$/.test(path)
}

/**
 * @param href Shared viewer link from a message or the embedded address bar.
 * @param server Active account URL, including any deployment prefix.
 * @returns The artifact ID only for a canonical viewer on this account's server.
 */
export function resolveArtifactLinkId(href: string, server: string) {
  if (!URL.canParse(server) || !URL.canParse(href, server)) return
  const url = new URL(href, server)
  const base = new URL(server)
  if (url.origin !== base.origin || url.username || url.password || url.search || !/^https?:$/.test(url.protocol)) return
  const prefix = base.pathname.replace(/\/$/, '')
  if (!url.pathname.startsWith(prefix + '/')) return
  const match = /^\/(?:artifact\/(art_[\w-]+)|api\/artifacts\/(art_[\w-]+)\/view)$/.exec(url.pathname.slice(prefix.length))
  return match?.[1] ?? match?.[2]
}

function resolveChannel(url: URL, sessionId: string) {
  return JSON.stringify([url.origin, url.pathname, sessionId])
}

/**
 * @param url Server-issued viewer URL.
 * @param sessionId Local browser session receiving the draft.
 * @returns An ephemeral key for the trusted viewer's launch fragment.
 */
export function resolveArtifactChannel(url: URL, sessionId: string) {
  const id = resolveChannel(url, sessionId)
  const key = channels.get(id) ?? crypto.getRandomValues(new Uint8Array(32))
  channels.delete(id)
  channels.set(id, key)
  if (channels.size > ARTIFACT_CHANNEL_LIMIT) channels.delete(channels.keys().next().value!)
  return btoa(String.fromCharCode(...key))
}

/**
 * @param href Active tab URL reported by the browser stream.
 * @param server Current account server.
 * @param sessionId Session currently displayed by the composer.
 * @returns A draft from a viewer opened by this client, or undefined for unrelated navigation.
 */
export async function readArtifactDraft(href: string, server: string, sessionId: string) {
  if (!URL.canParse(href) || !URL.canParse(server)) return
  const url = new URL(href)
  if (url.origin !== new URL(server).origin || url.search || !isArtifactViewer(url.pathname)) return
  const prefix = '#harness-ask='
  if (!url.hash.startsWith(prefix) || url.hash.length > ARTIFACT_FRAGMENT_LIMIT) return
  if (consumed.has(url.hash)) return
  const secret = channels.get(resolveChannel(url, sessionId))
  if (!secret) return
  try {
    const bytes = Uint8Array.from(atob(url.hash.slice(prefix.length)), c => c.charCodeAt(0))
    const key = await crypto.subtle.importKey('raw', secret, 'AES-GCM', false, ['decrypt'])
    const decrypted = await crypto.subtle.decrypt({
      name: 'AES-GCM', iv: bytes.slice(0, ARTIFACT_IV_BYTES), additionalData: new TextEncoder().encode(url.pathname)
    }, key, bytes.slice(ARTIFACT_IV_BYTES))
    const { text, at, sessionId: editor } = JSON.parse(new TextDecoder().decode(decrypted))
    if (typeof at !== 'number' || Math.abs(Date.now() - at) > ARTIFACT_DRAFT_TTL || consumed.has(url.hash)) return
    if (typeof text !== 'string' || !text.length || text.length > ARTIFACT_DRAFT_LIMIT) return
    if (editor !== undefined && (typeof editor !== 'string' || !/^[a-zA-Z0-9_-]{0,128}$/.test(editor))) return
    consumed.add(url.hash)
    setTimeout(() => consumed.delete(url.hash), ARTIFACT_DRAFT_TTL)
    return { text, editor: editor ?? sessionId }
  } catch {
    // Untrusted links and stale tabs must never modify a draft.
    return
  }
}
