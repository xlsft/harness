// The server's object store, as frontends read it. An <img> or a <video> cannot send the agent token, and frontends hold
// no server credentials, so the client signs read tickets (AgentService.CreateObjectTicket) and serves the bytes itself:
// GET <agent url>/objects/<sha256>?ticket=... The answer is safe to point a tag at: raster images and PDFs render, a
// <video> plays, anything else comes back as opaque bytes.

export interface ObjectRef {
  sha256: string
  size: number
  mediaType: string
  name?: string
}

export interface ObjectTicket {
  available: boolean
  ticket: string
  // RFC 3339.
  expiresAt: string
  baseUrl: string
}

export type ObjectTicketSource = () => Promise<ObjectTicket>

// A ticket is asked for again this long before it ends.
const RENEW_MS = 60 * 60_000

// Where the current ticket is kept: a shallowRef from the store, which is what makes objectUrl reactive.
let ticket: { value: ObjectTicket | null } = { value: null }
let source: ObjectTicketSource | null = null
let pending: Promise<void> | undefined

function renew() {
  if (!source || pending) return pending
  const cell = ticket
  pending = source().then((value) => {
    if (cell === ticket) cell.value = value
  })
  // Background image reads retry on the next render. Explicit readers await the original promise.
  function release() {
    if (cell === ticket) pending = undefined
  }
  void pending.then(release, release)
  return pending
}

/**
 * Bind object URLs to one client.
 * @param s Ticket provider for the selected client, or null to disconnect.
 * @param cell Reactive ticket holder unique to this binding.
 * @returns A cleanup action that cannot invalidate a newer binding.
 */
export function setObjectTicketSource(s: ObjectTicketSource | null, cell: { value: ObjectTicket | null } = { value: null }) {
  source = s
  ticket = cell
  pending = undefined
  renew()
  return () => {
    if (ticket !== cell) return
    source = null
    pending = undefined
    ticket = { value: null }
    cell.value = null
  }
}

/**
 * The URL of an object for a tag or a fetch, for anything that holds a reference: `ToolImage.object`, a sent file, an
 * avatar. '' until the first ticket has arrived, and when the client has no server. Reactive: a template using it
 * re-renders when the ticket comes or is renewed.
 */
export function objectUrl(ref: Pick<ObjectRef, 'sha256'> | null | undefined): string {
  const t = ticket.value
  if (!t || (t.available && Date.parse(t.expiresAt) - Date.now() < RENEW_MS)) renew()
  if (!t?.available || !ref?.sha256) return ''
  return `${t.baseUrl.replace(/\/+$/, '')}/objects/${ref.sha256}?ticket=${encodeURIComponent(t.ticket)}`
}

/** The bytes of an object; throws when they are not there (not uploaded yet, or no server). */
export async function fetchObject(ref: Pick<ObjectRef, 'sha256'>): Promise<Uint8Array<ArrayBuffer>> {
  const cell = ticket
  if (!cell.value) await renew()
  if (cell !== ticket) throw new Error('The object store is not available')
  const url = objectUrl(ref)
  if (!url) throw new Error('The object store is not available')
  const res = await fetch(url)
  if (!res.ok) throw new Error(res.status === 404 ? 'The file has not reached the server yet' : `The object store answered ${res.status}`)
  const bytes = await res.arrayBuffer()
  if (cell !== ticket) throw new Error('The object store is not available')
  return new Uint8Array(bytes)
}

// Where an image of a tool result can be shown from: its data URL, or the object store once the ticket is there.
export function imageSrc(img: { url: string, object?: ObjectRef }): string {
  return img.object ? objectUrl(img.object) : img.url
}
