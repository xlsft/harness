export { PAGE_THEME } from "../lib/branding.ts";

/** Apply only presentation tokens, retaining them for reloads of this history entry. */
export const PAGE_THEME_SCRIPT = String.raw`
function applyTheme() {
  const prefix = '#harness-theme='
  const supplied = location.hash.startsWith(prefix)
  const device = location.pathname === '/device'
  let raw = supplied ? location.hash.slice(prefix.length) : history.state?.artifactTheme
  const colors = ['ground','surface','hover','raised','line','line-strong','text','strong','muted','accent','on-accent','ok','bad']
  const radii = ['control','box','panel']
  // The desktop browser and the web console have separate storage. Keep a device
  // handoff in this tab through MFA and form posts, never in account preferences.
  try {
    if (device && supplied && raw.length <= 2048) sessionStorage.setItem('harness-device-theme', raw)
    if (device && !new URLSearchParams(location.search).has('return')) raw ??= sessionStorage.getItem('harness-device-theme')
    if (!raw) {
      const cached = JSON.parse(localStorage.getItem('harness-theme-vars') || 'null')
      if (cached?.vars) {
        const params = new URLSearchParams({ scheme: cached.kind, font: cached.vars['--font-sans'] || '' })
        for (const key of colors) params.set(key, cached.vars['--color-' + key] || '')
        for (const key of radii) params.set(key, cached.vars['--radius-' + key] || '')
        raw = params.toString()
      }
    }
  } catch { /* Private browsing can disable storage. The CSS defaults still work. */ }
  if (typeof raw !== 'string' || raw.length > 2048) return
  const theme = new URLSearchParams(raw)
  if (supplied) history.replaceState({artifactTheme: raw}, '', location.pathname + location.search)
  const style = document.documentElement.style
  const scheme = theme.get('scheme')
  if (scheme === 'light' || scheme === 'dark') style.colorScheme = scheme
  for (const name of colors) {
    const color = theme.get(name)
    if (/^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(color)) style.setProperty('--color-' + name, color)
  }
  for (const name of radii) {
    const radius = theme.get(name)
    if (/^\d{1,2}(?:\.\d+)?px$/.test(radius)) style.setProperty('--radius-' + name, radius)
  }
  const font = theme.get('font')
  if (font && /^[a-z0-9 ,.'"_-]{1,256}$/i.test(font)) style.setProperty('--font-sans', font)
}
applyTheme()
addEventListener('hashchange', applyTheme)
addEventListener('storage', event => { if (event.key === 'harness-theme-vars') applyTheme() })
`;
