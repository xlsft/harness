/**
 * @param raw Candidate absolute link from a message or artifact.
 * @returns A normalized HTTP(S) URL or an empty string for unsupported links.
 */
export function httpLink(raw = ''): string {
  try {
    const url = new URL(raw)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : ''
  } catch {
    return ''
  }
}
