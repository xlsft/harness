import type { DiffBaseKind, SessionFileDiff } from '~/lib/files/sessionDiff'

/** A deterministic version for a state the mock transport computes (the client hashes its response). */
export function diffVersion(files: SessionFileDiff[], truncated = false, base: DiffBaseKind = 'all'): string {
  let h = 5381
  const text = JSON.stringify([files, truncated, base])
  for (let i = 0; i < text.length; i++) h = (h * 33 + text.charCodeAt(i)) >>> 0
  return h.toString(16)
}
