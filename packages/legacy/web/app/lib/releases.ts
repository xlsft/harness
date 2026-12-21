// Releases of harness on GitHub: the newest stable version, what "newer" means, and what an admin runs to upgrade a server.
// The client decides all of this; the server never updates itself and isn't asked.

export const RELEASES_URL = 'https://github.com/xlsft/harness/releases'
export const SERVER_IMAGE = 'ghcr.io/xlsft/harness'

const RELEASES_API = 'https://api.github.com/repos/xlsft/harness/releases'
const LATEST_API = `${RELEASES_API}/latest`
const releaseApi = (tag: string) => `https://api.github.com/repos/xlsft/harness/releases/tags/${encodeURIComponent(`v${tag.replace(/^v/, '')}`)}`

interface Version {
  core: [number, number, number]
  pre: string
}

function parse(v: string): Version | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(v.trim())
  return m ? { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ?? '' } : null
}

function comparePre(a: string, b: string) {
  const as = a.split('.')
  const bs = b.split('.')
  for (let i = 0; i < Math.min(as.length, bs.length); i++) {
    const an = /^\d+$/.test(as[i]!) ? Number(as[i]) : null
    const bn = /^\d+$/.test(bs[i]!) ? Number(bs[i]) : null
    if (an !== null && bn !== null) {
      if (an !== bn) return an - bn
    } else if (an !== null) {
      return -1
    } else if (bn !== null) {
      return 1
    } else if (as[i] !== bs[i]) {
      return as[i]! < bs[i]! ? -1 : 1
    }
  }
  return as.length - bs.length
}

/** Whether release `tag` is newer than `current`. A pre-release sorts before its final version. */
export function isNewer(tag: string, current: string) {
  const a = parse(tag)
  const b = parse(current)
  if (!a || !b) return false
  for (let i = 0; i < 3; i++) {
    if (a.core[i] !== b.core[i]) return a.core[i]! > b.core[i]!
  }
  if (!a.pre || !b.pre) return !a.pre && !!b.pre
  return comparePre(a.pre, b.pre) > 0
}

/** A build not made by the release workflow reports 0.0.0-dev: no comparison means anything for it. */
export const isDevVersion = (v: string) => v.endsWith('-dev')

/** The newest stable release's tag. Never a pre-release or a draft: GitHub's "latest" is neither. */
export async function latestReleaseTag(fetcher: typeof fetch = fetch): Promise<string> {
  const res = await fetcher(LATEST_API, { headers: { Accept: 'application/vnd.github+json' } })
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
  const body = await res.json() as { tag_name?: string }
  if (!body.tag_name || !parse(body.tag_name)) throw new Error('GitHub answered without a version')
  return body.tag_name
}

/** The description of release `tag` as it stands on GitHub, where people can edit it; empty when it has none. */
export async function releaseNotes(tag: string, fetcher: typeof fetch = fetch): Promise<string> {
  const res = await fetcher(releaseApi(tag), { headers: { Accept: 'application/vnd.github+json' } })
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
  const body = await res.json() as { body?: string | null }
  return body.body?.trim() ?? ''
}

/**
 * Combine published changes in the offered upgrade range, newest first.
 * @param current Installed desktop version.
 * @param target Version selected by the updater, including its channel and policy.
 * @param fallback Notes from the updater when the target is missing from GitHub.
 * @param fetcher GitHub HTTP transport.
 * @returns Markdown grouped by version, without repeated installation instructions.
 */
export async function upgradeNotes(current: string, target: string, fallback: string, fetcher: typeof fetch = fetch) {
  if (!isNewer(target, current) || isDevVersion(current)) return fallback
  const entries = new Map<string, string>()
  const latest = target.replace(/^v/, '')
  if (fallback.trim()) entries.set(latest, fallback.trim())
  for (let page = 1; ; page++) {
    const response = await fetcher(`${RELEASES_API}?per_page=100&page=${page}`, {
      headers: { Accept: 'application/vnd.github+json' }
    })
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
    const releases = await response.json() as { tag_name: string, draft?: boolean, body?: string | null }[]
    for (const release of releases) {
      const tag = release.tag_name?.trim().replace(/^v/, '')
      if (release.draft || !tag || !isNewer(tag, current) || isNewer(tag, target)) continue
      const changes = release.body?.split(/^## Desktop app \(macOS\)\s*$/m, 1)[0]?.trim()
      if (changes) entries.set(tag, changes)
    }
    if (!releases.length || !response.headers.get('link')?.includes('rel="next"')) break
  }
  return [...entries].sort(([a], [b]) => isNewer(a, b) ? -1 : isNewer(b, a) ? 1 : 0)
    .map(([tag, body]) => `# v${tag}\n\n${body}`).join('\n\n')
}

/** What an admin runs to move a server to `tag`: pull, then replace the container on the same volume and environment. */
export function serverUpgradeCommands(tag: string) {
  const image = `${SERVER_IMAGE}:${tag.replace(/^v/, '')}`
  return [
    `docker pull ${image}`,
    'docker exec harness pg_dump -U harness -Fc harness > harness-$(date +%F).dump',
    'docker stop harness && docker rm harness',
    `docker run -d --name harness ... ${image}   # the same -p, -v and -e as before`
  ].join('\n')
}
