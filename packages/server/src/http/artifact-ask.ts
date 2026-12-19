/** Only the trusted viewer chooses the editing session. The sandbox supplies quoted text. */
export const ARTIFACT_ASK_SCRIPT = String.raw`
const page = get('page')
const ask = get('ask')
let selection = ''
function resetSelection() {
  selection = ''
  ask.hidden = true
}
page.addEventListener('load', resetSelection)
window.addEventListener('message', event => {
  if (event.source !== page.contentWindow || event.origin !== 'null' || typeof event.data?.text !== 'string') return
  const text = event.data.text.slice(0, 4000).trim()
  if (event.data.type === 'harness:selection') {
    selection = text
    ask.hidden = !text
  }
  if (event.data.type === 'harness:ask' && text && navigator.userActivation?.isActive) openAgent(text)
})
ask.onclick = () => openAgent(selection)
get('askPage').onclick = () => openAgent(selection)
async function openAgent(selected) {
  if (document.querySelector('dialog[open]')) return
  closeMenus()
  const version = new URL(page.src).searchParams.get('version')
  const path = location.pathname.split('/')
  const id = path.at(-1) === 'view' ? path.at(-2) : path.at(-1)
  const title = get('title').textContent.replace(/\s+/g, ' ')
  const sessionId = page.dataset.session || ''
  const quote = selected ? '\n> ' + selected.replace(/\r?\n/g, '\n> ') : ''
  const text = ('> Artifact ' + id + ' · v' + version + ' · ' + title + quote)
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '').slice(0, 5100).trimEnd() + '\n\n'
  try {
    const secret = new URLSearchParams(history.state?.artifactTheme).get('ask')
    if (!secret || !crypto.subtle) {
      const target = sessionId ? 'session/' + sessionId : 'new'
      const url = new URL('harness://' + target)
      url.searchParams.set('prompt', text)
      if (url.href.length > 32768) throw new Error()
      location.href = url.href
      return
    }
    const key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(secret), c => c.charCodeAt(0)), 'AES-GCM', false, ['encrypt'])
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const encoder = new TextEncoder()
    const payload = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(location.pathname) }, key, encoder.encode(JSON.stringify({ text, sessionId, at: Date.now() })))
    const fragment = '#harness-ask=' + btoa(String.fromCharCode(...iv, ...new Uint8Array(payload)))
    history.replaceState(history.state, '', fragment)
    setTimeout(() => {
      if (location.hash !== fragment) return
      history.replaceState(history.state, '', location.pathname)
      get('status').textContent = 'Could not reach Harness. Reopen the artifact and try again.'
    }, 5000)
  } catch {
    get('status').textContent = 'Could not open Harness. Try a shorter selection.'
  }
}
`;
