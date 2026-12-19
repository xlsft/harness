/**
 * Match the platform reported by the browser. A Mac user agent can say Intel on Apple Silicon.
 * @param agent Browser user agent.
 * @param touchPoints Maximum simultaneous touches, to distinguish iPadOS from macOS.
 * @param architecture CPU architecture hint when available.
 * @returns The platform key used by the client picker.
 */
export function resolvePlatform(agent: string, touchPoints: number, architecture?: string) {
  if (/Android/i.test(agent)) return 'Android'
  if (/iPhone|iPad|iPod/i.test(agent) || (/Macintosh/i.test(agent) && touchPoints > 1)) return 'iOS'
  if (/Windows/i.test(agent)) return 'Windows'
  if (/Linux/i.test(agent)) return 'Linux'
  if (/Macintosh|Mac OS X/i.test(agent) && /^(x86|x64|amd64|x86_64)$/i.test(architecture ?? '')) return 'Intel'
  return 'ARM64'
}

/**
 * Select only desktop disk images from the publisher's release, excluding CLI archives.
 * @param assets GitHub release assets.
 * @returns Download links keyed by the macOS architecture shown in the menu.
 */
export function resolveDownloads(assets: { name: string, browser_download_url: string }[]) {
  const links: Partial<Record<'ARM64' | 'Intel', string>> = {}
  for (const asset of assets) {
    const match = /^harness_([\w.-]+)_darwin_(arm64|amd64)\.dmg$/.exec(asset.name)
    if (!match || asset.browser_download_url !== `https://github.com/xlsft/harness/releases/download/v${match[1]}/${asset.name}`) continue
    links[match[2] === 'arm64' ? 'ARM64' : 'Intel'] = asset.browser_download_url
  }
  return links
}
