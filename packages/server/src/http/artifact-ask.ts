/** Trusted selection controls live outside the page's opaque iframe. */
export const ARTIFACT_ASK_DIALOG = `
<dialog id="question" aria-labelledby="askTitle">
<form method="dialog"><label id="askTitle" for="draft">Ask Agent</label>
<textarea id="draft" rows="8" maxlength="6000" spellcheck="false"></textarea>
<small id="askHint">Review this draft before sending it in Harness.</small>
<button value="cancel">Cancel</button><button type="button" id="copyDraft">Copy</button>
<button type="button" id="openDraft">Open Harness</button></form></dialog>`;

/** Draft handoff uses the current tab's ephemeral key in embedded browsers and a desktop link elsewhere. */
export const ARTIFACT_ASK_SCRIPT = String.raw`
const page = get('page')
const ask = get('ask')
const question = get('question')
const draft = get('draft')
const hint = get('askHint')
const openDraft = get('openDraft')
let selection = ''
function channel() {
  return new URLSearchParams(history.state?.artifactTheme).get('ask')
}
function review(text) {
  if (question.open || document.querySelector('dialog[open]')) return
  closeMenus()
  const version = new URL(page.src).searchParams.get('version')
  const path = location.pathname.split('/')
  const id = path.at(-1) === 'view' ? path.at(-2) : path.at(-1)
  const title = get('title').textContent.replace(/\s+/g, ' ')
  const quote = text ? '\n> ' + text.replace(/\r?\n/g, '\n> ') : ''
  draft.value = ('> Artifact ' + id + ' · v' + version + ' · ' + title + quote).slice(0, 5100) + '\n\n'
  hint.textContent = 'Review this draft before sending it in Harness.'
  openDraft.textContent = channel() && crypto.subtle ? 'Add to chat' : 'Open Harness'
  question.showModal()
  draft.focus()
  draft.setSelectionRange(draft.value.length, draft.value.length)
}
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
  if (event.data.type === 'harness:ask' && text) review(text)
})
ask.onclick = () => review(selection)
get('askPage').onclick = () => review(selection)
get('copyDraft').onclick = async () => {
  try {
    await navigator.clipboard.writeText(draft.value)
    hint.textContent = 'Copied'
  } catch {
    draft.select()
    hint.textContent = 'Copy the selected text and paste it in Harness.'
  }
}
openDraft.onclick = async () => {
  const text = draft.value.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '').trimEnd()
  if (!text) return
  try {
    const secret = channel()
    if (!secret || !crypto.subtle) {
      const url = 'harness://new?prompt=' + encodeURIComponent(text)
      if (url.length > 32768) throw new Error()
      location.href = url
      return
    }
    openDraft.disabled = true
    const key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(secret), c => c.charCodeAt(0)), 'AES-GCM', false, ['encrypt'])
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const encoder = new TextEncoder()
    const payload = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(location.pathname) }, key, encoder.encode(JSON.stringify({ text, at: Date.now() })))
    if (!question.open) return
    const fragment = '#harness-ask=' + btoa(String.fromCharCode(...iv, ...new Uint8Array(payload)))
    history.replaceState(history.state, '', fragment)
    hint.textContent = 'Waiting for Harness…'
    const finish = () => {
      if (location.hash === fragment) {
        history.replaceState(history.state, '', location.pathname)
        hint.textContent = 'No answer from Harness. Copy the draft or reopen the page.'
      } else question.close()
      openDraft.disabled = false
      removeEventListener('hashchange', finish)
      clearTimeout(timer)
    }
    const timer = setTimeout(finish, 5000)
    addEventListener('hashchange', finish)
  } catch {
    openDraft.disabled = false
    hint.textContent = 'Could not open Harness. Copy the draft instead.'
  }
}
`;
