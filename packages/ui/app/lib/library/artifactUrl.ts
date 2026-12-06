// Where a published page is served from. On this machine the client answers on localhost, and a page under
// <label>.localhost gets an origin of its own: its IndexedDB belongs to that one artifact, while the app's own origin
// (and every other artifact's) stays out of reach. A public share link or a remote client cannot use that, and keeps
// the opaque origin the sandbox gives it.
export function artifactHost(id: string): string {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  const safe = id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'artifact'
  return `${safe}-${(h >>> 0).toString(36)}`
}

export function isolatedArtifactBase(baseUrl: string, id: string): URL {
  const base = new URL(baseUrl)
  const host = base.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host !== 'localhost' && host !== '127.0.0.1' && host !== '::1') return base
  base.hostname = `${artifactHost(id)}.localhost`
  return base
}
