import { ARTIFACT_ASK_SCRIPT } from "./artifact-ask.ts";
import { PAGE_THEME, PAGE_THEME_SCRIPT } from "./page-theme.ts";
import { randomBytes } from "node:crypto";
import type { artifactPage } from "../services/artifacts.ts";
import { esc } from "./result-page.ts";

const ARTIFACT_STYLE = `
${PAGE_THEME}
*{box-sizing:border-box}body{margin:0;background:var(--color-ground);color:var(--color-text);display:flex;height:100dvh;flex-direction:column}
header,section,form{display:flex;align-items:center;gap:6px}header{padding:5px 10px;font-size:13px;border-bottom:1px solid var(--color-line);position:relative}
section{min-width:0;flex:1}section svg,header details{flex:none}strong{color:var(--color-strong);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}
button,summary,a,label,input{font:inherit;color:inherit;border:0;background:transparent;border-radius:var(--radius-control);padding:7px 10px;cursor:pointer;text-decoration:none;display:block}
summary{padding:5px 8px;font-size:12px;line-height:17px;list-style:none;white-space:nowrap}summary::-webkit-details-marker{display:none}summary:hover,details[open] summary,button:hover,a:hover,label:hover{background:var(--color-raised)}
details{position:relative}aside,dialog{background:var(--color-hover);color:inherit;border:1px solid var(--color-line-strong);box-shadow:0 10px 36px #0003;border-radius:var(--radius-box);padding:4px}
aside{font-size:12.5px;position:absolute;z-index:2;right:0;top:calc(100% + 6px);width:min(280px,calc(100vw - 24px));max-height:calc(100dvh - 52px);overflow:auto}
section details{position:static}section aside{left:10px;right:auto;top:calc(100% - 4px)}
aside button,aside a{width:100%;text-align:left}small{color:var(--color-muted);display:block;padding:5px 10px}aside label{display:grid;grid-template-columns:16px 1fr;gap:2px 9px;align-items:center;line-height:20px}
label small{grid-column:2;padding:0;line-height:16px}
input[type=radio],input[type=checkbox]{margin:0;padding:0;width:14px;height:14px;justify-self:center}input[type=text]{border:1px solid var(--color-line);width:100%;cursor:text}
dialog{border-radius:var(--radius-panel);width:min(380px,90vw);padding:18px}dialog::backdrop{background:#0007}form{flex-wrap:wrap;justify-content:flex-end;gap:12px}form label{width:100%;padding:0}form label:hover{background:none}
.danger{color:var(--color-bad)}.access{border:1px solid var(--color-line)}hr{border:0;border-top:1px solid var(--color-line)}
#ask{position:fixed;z-index:1;box-shadow:0 2px 8px #0003;user-select:none;background:var(--color-accent);color:var(--color-on-accent);padding:5px 9px;font-size:12px;white-space:nowrap}
/* Keep the dismissal click in the viewer, out of the sandbox. */
header:has(details[open]) ~ iframe{pointer-events:none}
iframe{border:0;width:100%;flex:1;min-height:0;background:var(--color-surface)}output:not(:empty){padding:8px 16px;background:var(--color-hover)}[hidden]{display:none}
@media(max-width:620px){header>details{position:static}aside{right:8px;top:100%}header{gap:2px}}
@media(max-width:400px){header{padding-inline:6px}section{gap:2px}summary{padding-inline:6px}section svg{display:none}}
`;

const renderArtifactScript = (canAsk: boolean) => `
const get = id => document.getElementById(id)
const menus = document.querySelectorAll('details')
const closeMenus = () => menus.forEach(menu => menu.open = false)
document.addEventListener('click', event => menus.forEach(menu => {
  if (!menu.contains(event.target)) menu.open = false
}))
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeMenus()
})
${canAsk ? ARTIFACT_ASK_SCRIPT : ""}
const link = new URL(location.pathname, location.origin).href
const share = link.replace(new RegExp("/api/artifacts/([^/]+)/view$"), '/artifact/$1')
get('copy').onclick = async () => {
  closeMenus()
  try {
    await navigator.clipboard.writeText(share)
    get('status').textContent = 'Link copied'
  } catch {
    get('link').hidden = false
    get('link').value = share
    get('link').select()
  }
}
document.querySelectorAll('[data-version]').forEach(button => button.onclick = () => {
  const query = '?version=' + button.dataset.version
  ${canAsk ? "resetSelection()" : ""}
  const content = new URL(get('page').src).pathname
  get('page').dataset.session = button.dataset.session || ''
  get('page').src = content + query
  get('download').href = content + query + '&download=1'
  get('version').textContent = button.textContent + ' ▾'
  closeMenus()
})
const access = get('access')
if (access) {
  let pending = false
  let visibility = access.dataset.visibility
  let indexable = get('index').checked
  const sync = () => {
    const selected = document.querySelector('input[value="' + visibility + '"]')
    selected.checked = true
    get('audience').textContent = selected.dataset.label + ' ▾'
    get('index').checked = indexable
    get('indexRow').hidden = visibility !== 'public'
  }
  sync()
  async function save(patch, method = 'PATCH') {
    if (pending) return
    pending = true
    const controls = document.querySelectorAll('button,input')
    controls.forEach(control => control.disabled = true)
    get('status').textContent = 'Saving…'
    try {
      const response = await fetch(link, { method, headers: {'Content-Type':'application/json'}, body:JSON.stringify(patch) })
      if (!response.ok) throw new Error('Could not save (' + response.status + '). Reopen the artifact and try again.')
      if (method === 'DELETE') {
        document.body.textContent = 'Artifact deleted'
        return
      }
      const saved = await response.json()
      const reload = visibility !== saved.visibility
      visibility = saved.visibility
      indexable = saved.indexable
      document.title = get('title').title = get('title').textContent = saved.title
      get('status').textContent = 'Saved'
      if (reload) location.reload()
      closeMenus()
      get('edit').close()
    } catch (error) {
      get('status').textContent = get('error').textContent = error.message
    } finally {
      pending = false
      controls.forEach(control => control.disabled = false)
      sync()
    }
  }
  access.onchange = event => {
    if (event.target === get('index')) save({indexable:event.target.checked})
    else save({visibility:event.target.value})
  }
  const edit = remove => {
    closeMenus()
    const title = get('title').textContent
    get('error').textContent = ''
    get('prompt').textContent = remove ? 'Type “' + title + '” to delete all versions' : 'Rename artifact'
    get('name').value = remove ? '' : title
    get('submit').textContent = remove ? 'Delete' : 'Save'
    get('submit').className = remove ? 'danger' : ''
    get('edit').showModal()
    get('name').select()
    get('form').onsubmit = event => {
      event.preventDefault()
      if (!remove) return save({title:get('name').value})
      if (get('name').value === title) save({}, 'DELETE')
      else get('error').textContent = 'Enter the exact title to confirm.'
    }
  }
  get('rename').onclick = () => edit(false)
  get('remove').onclick = () => edit(true)
  get('cancel').onclick = () => get('edit').close()
}
`;

/**
 * @param page Authorized metadata for the current viewer.
 * @param method GET or HEAD.
 * @param content Relative path scoped to the viewer grant for this route.
 * @returns Trusted server controls surrounding an isolated, separately authorized document.
 */
export function renderArtifact({ row, versions, mine }: Awaited<ReturnType<typeof artifactPage>>, method: string, content: string): Response {
  const nonce = randomBytes(18).toString("base64");
  const title = esc(row.title);
  const canAsk = row.visibility !== "public";
  const sessionAttr = (id?: string) => canAsk && mine && id && /^[a-zA-Z0-9_-]{1,128}$/.test(id)
    ? ` data-session="${id}"` : "";
  const current = versions.find(v => v.number === row.currentVersion);
  const options = [
    ["private", "Private", "Only you"],
    ["shared", "Organisation", "Everyone signed in on this server"],
    ["public", "Public", "Anyone with the link"],
  ] as const;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style nonce="${nonce}">${ARTIFACT_STYLE}</style><script nonce="${nonce}">${PAGE_THEME_SCRIPT}</script></head><body>
<header><section><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--color-accent)" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="14" height="14" rx="3"/><path d="M8 17v2q0 2 2 2h9q2 0 2-2V10q0-2-2-2h-2"/></svg>
<strong id="title" title="${title}">${title}</strong>
<details><summary aria-label="Artifact actions">•••</summary><aside>
<small>Edited ${row.updatedAt.toISOString().slice(0, 10)}</small><hr>
${mine ? '<button id="rename">Rename</button>' : ""}
${canAsk ? '<button id="askPage">Ask Agent</button>' : ""}<button id="copy">Copy link</button><a id="download" href="${esc(content)}?version=${row.currentVersion}&amp;download=1" download>Download</a>
${mine ? '<hr><button id="remove" class="danger">Delete</button>' : ""}
</aside></details></section>
${versions.length > 1 ? `<details><summary id="version">Version ${row.currentVersion} ▾</summary><aside>${versions.map(v => `<button data-version="${v.number}"${sessionAttr(v.sessionId)}>Version ${v.number}</button>`).join("")}</aside></details>` : ""}
${mine ? `<details id="access" data-visibility="${row.visibility}"><summary id="audience" class="access" aria-label="Who can open this artifact">Access ▾</summary><aside>
<small>Who can open this artifact</small>
${options.map(([value, label, hint]) => `<label><input type="radio" name="access" value="${value}" data-label="${label}">${label}<small>${hint}</small></label>`).join("")}
<label id="indexRow" hidden><input type="checkbox" id="index" ${row.indexable ? "checked" : ""}>Allow search indexing</label>
</aside></details>` : ""}
</header><output id="status" role="status"></output><input hidden readonly id="link" type="text" aria-label="Artifact link">
${mine ? `<dialog id="edit"><form id="form"><label for="name" id="prompt"></label><input type="text" id="name" required maxlength="200">
<div id="error" role="alert"></div><button id="cancel" type="button">Cancel</button><button id="submit" type="submit">Save</button></form></dialog>` : ""}
${canAsk ? '<button hidden id="ask">Ask Agent</button>' : ""}
<iframe id="page"${sessionAttr(current?.sessionId)} sandbox="allow-scripts" referrerpolicy="no-referrer" title="${title}" src="${esc(content)}?version=${row.currentVersion}"></iframe>
<script nonce="${nonce}">${renderArtifactScript(canAsk)}</script></body></html>`;
  return new Response(method === "HEAD" ? null : html, { headers: {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "private, no-store",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "content-security-policy": `default-src 'none'; frame-src 'self'; connect-src 'self'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    ...(row.visibility === "public" && row.indexable ? {} : { "x-robots-tag": "noindex" }),
  } });
}
