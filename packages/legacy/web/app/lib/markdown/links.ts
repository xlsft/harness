import type { IconName } from '~~/modules/ui/utils/icons'
import { PROVIDER_LOGOS } from '~~/modules/ui/utils/providerLogos'

/** Display hints derived locally so links stay recognizable offline. */
export interface LinkHint {
  icon: IconName
  badge?: string
  favicon?: Record<'light' | 'dark', string>
  artifact?: string
}

function createLogo(service: string, light: string, dark: string) {
  const svg = PROVIDER_LOGOS[service]!
  const render = (color: string) => `data:image/svg+xml,${encodeURIComponent(svg.replaceAll('currentColor', color))}`
  return { light: render(light), dark: render(dark) }
}

const LINK_GITHUB = createLogo('github', '#181717', '#ffffff')
const LINK_GITLAB = createLogo('gitlab', '#d03800', '#ff9854')
const LINK_ROUTES: [RegExp, IconName, string][] = [
  [/^pull\/(\d+)\b/, 'pull-request', 'PR #'],
  [/^merge_requests\/(\d+)\b/, 'pull-request', 'MR !'],
  [/^issues\/(\d+)\b/, 'tasks', 'Issue #'],
  [/^discussions\/(\d+)\b/, 'chat', 'Discussion #'],
  [/^commit\/([a-f\d]{7})/i, 'commit', ''],
  [/^actions\/runs\/(\d+)\b/, 'play', 'Actions #'],
  [/^pipelines\/(\d+)\b/, 'play', 'Pipeline #'],
  [/^jobs\/(\d+)\b/, 'terminal', 'Job #'],
  [/^releases\/(?:tag\/)?([^/]+)/, 'flag', 'Release '],
  [/^blob\/.+\/([^/]+)$/, 'code', ''],
  [/^tree\/(.+)$/, 'branch', '']
]

/**
 * @param url Absolute web destination.
 * @returns Service and resource hints, or a generic link for unknown hosts.
 */
export function resolveLink(url: URL): LinkHint {
  const host = url.hostname.replace(/^www\./, '')
  const path = url.pathname
  const artifact = path.match(/\/(?:api\/)?artifacts?\/(art_[\w-]+)(?:\/(?:view|content))?\/?$/)?.[1]
    ?? (path === '/artifacts' ? url.searchParams.get('id')?.match(/^art_[\w-]+$/)?.[0] : undefined)
  if (artifact) return { icon: 'file', artifact }
  const github = host === 'github.com'
  const gitlab = host === 'gitlab.com' || host.startsWith('gitlab.')
  if (github || gitlab) {
    const favicon = github ? LINK_GITHUB : LINK_GITLAB
    const repository = path.match(github ? /^\/([^/]+\/[^/]+)(?:\/(.*))?$/ : /^\/(.+?)(?:\/-\/(.*))?$/)
    for (const [pattern, icon, prefix] of LINK_ROUTES) {
      const match = repository?.[2]?.match(pattern)
      if (match) return { icon, badge: prefix + match[1], favicon }
    }
    return { icon: 'folder', badge: repository?.[1], favicon }
  }
  if (host === 'bitbucket.org') {
    const pr = path.match(/^\/[^/]+\/[^/]+\/pull-requests\/(\d+)/)
    if (pr) return { icon: 'pull-request', badge: `Bitbucket PR #${pr[1]}` }
  }
  const issue = path.match(/\/(?:browse|issue)\/([a-z][\w]*-\d+)\b/i)
  if (issue) {
    if (host === 'linear.app') return { icon: 'tasks', badge: `Linear ${issue[1]}` }
    if (host.endsWith('.atlassian.net') || host.startsWith('jira.')) return { icon: 'tasks', badge: `Jira ${issue[1]}` }
    if (host.endsWith('.youtrack.cloud') || host.startsWith('youtrack.')) return { icon: 'tasks', badge: `YouTrack ${issue[1]}` }
  }
  if (host === 'figma.com') return { icon: 'design', badge: 'Figma' }
  if (host === 'npmjs.com' && path.startsWith('/package/')) return { icon: 'box', badge: 'npm' }
  if (host === 'pypi.org' && path.startsWith('/project/')) return { icon: 'box', badge: 'PyPI' }
  if (host.endsWith('.slack.com') && path.startsWith('/archives/')) return { icon: 'chat', badge: 'Slack' }
  return { icon: 'link' }
}
