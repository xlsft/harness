import type { BrowserFrame } from '~/lib/browser/types'

/** Encodes a binary frame (the mock's side of the wire). */
export function encodeFrame(f: Omit<BrowserFrame, 'data'>, data: Uint8Array) {
  const header = new TextEncoder().encode(JSON.stringify({
    tab: f.tabId, seq: f.seq, width: f.width, height: f.height, scale: f.scale, scrollX: f.scrollX, scrollY: f.scrollY, ts: f.timestamp, mime: f.mime
  }))
  const out = new Uint8Array(4 + header.length + data.length)
  new DataView(out.buffer).setUint32(0, header.length)
  out.set(header, 4)
  out.set(data, 4 + header.length)
  return out
}
