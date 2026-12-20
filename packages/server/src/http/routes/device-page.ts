/**
 * Minimal server-rendered device approval page (RFC 8628 "verification_uri").
 * GET  /device[?code=XXXX-XXXX]  sign-in form, code form, or approval form
 * POST /device                   approve / deny (form post, same-origin only, session cookie)
 */
import { defineHandler, type H3Event } from "h3";
import { hasUsers } from "../../auth/better-auth.ts";
import { getAuth } from "../../auth/better-auth.ts";
import { getLdapSettings } from "../../auth/ldap-config.ts";
import { hasFactor } from "../../auth/mfa.ts";
import { getSsoSettings, ssoButtons } from "../../auth/sso-config.ts";
import { safeReturnTo } from "../../auth/sso-sign-in.ts";
import { record } from "../../audit/log.ts";
import { config } from "../../env.ts";
import { decideDeviceAuthorization, findPendingByUserCode } from "../../services/devices.ts";
import { getPrincipal } from "../util.ts";
import { PAGE_THEME, PAGE_THEME_SCRIPT } from "../page-theme.ts";
import { WORDMARK_SVG } from "../wordmark.ts";

function esc(s: string | null | undefined): string {
  return (s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

interface PageParts {
  heading: string;
  text: string;
  body?: string;
}

function page(title: string, parts: PageParts, status = 200): Response {
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex, nofollow, noarchive, nosnippet, noimageindex">
<meta name="color-scheme" content="light dark">
<title>${esc(title)} · xlsft\`s harness</title>
<style>
${PAGE_THEME}
*{box-sizing:border-box}
html,body{margin:0;background:var(--color-ground);color:var(--color-text);-webkit-font-smoothing:antialiased}
body{font:13px/1.6 var(--font-sans);min-height:100vh;display:flex;flex-direction:column;padding:0 20px}
main{flex:1;display:flex;align-items:center;justify-content:center}
.col{width:100%;max-width:420px;display:flex;flex-direction:column;gap:24px}
.head{display:flex;flex-direction:column;gap:16px}
.title{display:flex;flex-direction:column;gap:6px}
.wordmark{height:22px;width:auto;align-self:flex-start;color:var(--color-strong)}
h1{margin:0;font-size:17px;line-height:1.4;font-weight:600;color:var(--color-strong)}
p{margin:0}.title p{color:var(--color-text)}
form{display:flex;flex-direction:column;gap:12px}
label{display:flex;flex-direction:column;gap:6px;font-size:12px;color:var(--color-muted)}
input{height:36px;padding:0 10px;border:1px solid var(--color-line-strong);border-radius:var(--radius-control);background:var(--color-ground);color:var(--color-strong);font:inherit;font-size:12.5px;outline:none}
input:-webkit-autofill{-webkit-box-shadow:0 0 0 40px var(--color-ground) inset;-webkit-text-fill-color:var(--color-strong)}
input:focus{border-color:var(--color-accent)}
button{height:36px;border:1px solid var(--color-line);border-radius:var(--radius-control);background:transparent;color:var(--color-text);font:inherit;font-size:12.5px;cursor:pointer}
button:hover{color:var(--color-strong)}
button.primary{background:var(--color-accent);border-color:var(--color-accent);color:var(--color-on-accent)}
.row{display:flex;gap:8px}.row button{flex:1}
.code{border-radius:var(--radius-box);font-size:24px;letter-spacing:.2em;color:var(--color-strong);text-align:center;padding:14px;border:1px solid var(--color-line-strong);background:var(--color-ground)}
.code.small{font-size:15px;padding:8px}
dl{display:grid;grid-template-columns:auto 1fr;gap:4px 16px;margin:0;font-size:12px}dt{color:var(--color-muted)}dd{margin:0;color:var(--color-strong)}
.err{color:var(--color-bad)}.err:empty{display:none}
.sso{display:flex;flex-direction:column;gap:8px}
a.btn{border-radius:var(--radius-control);display:flex;align-items:center;justify-content:center;height:36px;border:1px solid var(--color-line-strong);color:var(--color-strong);text-decoration:none;font-size:12.5px}
a.btn:hover{border-color:var(--color-accent)}
.or{display:flex;align-items:center;gap:10px;color:var(--color-muted);font-size:11.5px}.or::before,.or::after{content:"";flex:1;height:1px;background:var(--color-line)}
details summary{cursor:pointer;color:var(--color-muted);font-size:12px;margin-bottom:12px}
.qr{display:flex;justify-content:center;padding:12px;background:#fff}.qr svg{width:180px;height:180px}
.secret{font-size:12px;overflow-wrap:anywhere;color:var(--color-strong);text-align:center}
ul.codes{list-style:none;margin:0;padding:12px;border:1px solid var(--color-line-strong);display:grid;grid-template-columns:1fr 1fr;gap:4px 16px;font-size:12.5px;color:var(--color-strong)}
footer{display:flex;justify-content:center;gap:16px;padding:16px 0;font-size:11.5px}
footer a{color:var(--color-muted);text-decoration:none}footer a:hover{color:var(--color-strong)}
</style><script>${PAGE_THEME_SCRIPT}</script></head><body><main><div class="col"><div class="head">${WORDMARK_SVG}<div class="title"><h1>${parts.heading}</h1><p>${parts.text}</p></div></div>${parts.body ?? ""}</div></main>
<footer><a href="https://harness.xlsft.com">harness.xlsft.com ↗</a><a href="https://github.com/xlsft/harness">GitHub ↗</a></footer>
</body></html>`;
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-frame-options": "DENY",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; img-src data:",
    },
  });
}

const SIGN_IN = { heading: "Sign in to connect a device", text: "A device asked to join your harness account. Sign in, then confirm it." };
const SIGN_IN_WEB = { heading: "Sign in", text: "Use your account on this server." };

/** Where this page goes after signing in: the web UI when it came from there, else this page with the device's code. */
function afterSignIn(code: string, returnTo: string): string {
  if (returnTo) return returnTo;
  return "/device" + (code ? `?code=${encodeURIComponent(code)}` : "");
}

/** The identity providers' buttons; with SSO required the password form folds away for the break-glass admins. */
function ssoBlock(buttons: { id: string; name: string }[], next: string): string {
  if (!buttons.length) return "";
  const links = buttons.map((b) => `<a class="btn" href="/api/sso/${encodeURIComponent(b.id)}/start?return=${encodeURIComponent(next)}">Sign in with ${esc(b.name)}</a>`).join("");
  return `<div class="sso">${links}</div>`;
}

async function signInBody(code: string, returnTo: string): Promise<string> {
  const [ldap, buttons, sso] = await Promise.all([getLdapSettings(), ssoButtons(), getSsoSettings()]);
  const next = afterSignIn(code, returnTo);
  const form = signInForm(code, ldap.enabled, next);
  const block = ssoBlock(buttons, next);
  if (!block) return form;
  if (sso.require_sso) return `${block}<details><summary>Administrator sign-in</summary>${form}</details>`;
  return `${block}<div class="or">or</div>${form}`;
}

/** A session that owes its second factor: a code, or setting one up first. */
function mfaForm(next: string, enrolled: boolean): string {
  const nextJs = JSON.stringify(next);
  if (enrolled) {
    return `<form id="f"><label>Code from your authenticator, or a recovery code<input name="code" autocomplete="one-time-code" autocapitalize="none" spellcheck="false" autofocus required></label>
<p class="err" id="err"></p><button class="primary">Continue</button></form>
<script>
document.getElementById('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = await fetch('/api/auth/mfa/verify', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({code: String(new FormData(e.target).get('code')).trim()})});
  if (r.ok) location.href = ${nextJs};
  else document.getElementById('err').textContent = (await r.json().catch(() => ({}))).message || 'That code is not right';
});
</script>`;
  }
  return `<div id="setup"><p class="err" id="err"></p></div>
<script>
(async () => {
  const box = document.getElementById('setup');
  const fail = (m) => { document.getElementById('err').textContent = m; };
  const r = await fetch('/api/auth/mfa/enroll/start', {method:'POST'});
  if (!r.ok) return fail('Could not start the setup. Reload the page to try again.');
  const s = await r.json();
  box.innerHTML = '<div class="qr">' + s.qr_svg + '</div><p class="secret"></p><form id="f"><label>Code from your authenticator<input name="code" inputmode="numeric" autocomplete="one-time-code" required></label><p class="err" id="err"></p><button class="primary">Turn on</button></form>';
  box.querySelector('.secret').textContent = s.secret;
  document.getElementById('f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const c = await fetch('/api/auth/mfa/enroll/confirm', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({code: String(new FormData(e.target).get('code')).trim()})});
    const body = await c.json().catch(() => ({}));
    if (!c.ok) return fail(body.message || 'That code is not right');
    box.innerHTML = '<p>Keep these recovery codes somewhere safe. Each works once if you lose your authenticator, and they are not shown again.</p><ul class="codes"></ul><button class="primary" id="go" style="width:100%">Continue</button>';
    const ul = box.querySelector('.codes');
    for (const code of body.recovery_codes) { const li = document.createElement('li'); li.textContent = code; ul.appendChild(li); }
    document.getElementById('go').addEventListener('click', () => { location.href = ${nextJs}; });
  });
})();
</script>`;
}

/** `ldap`: LDAP sign-in is enabled; the server then decides between the directory and local accounts. */
function signInForm(code: string, ldap = false, next = afterSignIn(code, "")): string {
  return `${code ? `<div class="code small">${esc(code)}</div>` : ""}
<form id="f"><label>Email or username<input name="login" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
<label>Password<input name="password" type="password" autocomplete="current-password" required></label>
<p class="err" id="err"></p><button class="primary">Sign in</button></form>
<script>
document.getElementById('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const login = String(fd.get('login')).trim(), password = fd.get('password');
  const byEmail = login.includes('@');
  const r = ${ldap} ? await fetch('/api/auth/sign-in/ldap', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({login, password})})
    : await fetch(byEmail ? '/api/auth/sign-in/email' : '/api/auth/sign-in/username', {method:'POST', headers:{'content-type':'application/json'},
    body: JSON.stringify(byEmail ? {email: login, password} : {username: login, password})});
  if (r.ok) location.href = ${JSON.stringify(next)};
  else document.getElementById('err').textContent = r.status === 429 || r.status === 403 || r.status === 503
    ? (await r.json().catch(() => ({}))).message || 'Sign-in failed' : 'Sign-in failed';
});
</script>`;
}

const SETUP = { heading: "Create the first account", text: "This server has no accounts yet. The first one becomes its administrator; after that, sign-up closes and new people are added by an admin." };

function setupForm(code: string): string {
  return `${code ? `<div class="code small">${esc(code)}</div>` : ""}
<form id="f"><label>Name<input name="name" autocomplete="name" required></label>
<label>Username<input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" minlength="3" maxlength="30" pattern="[a-zA-Z0-9_.]+" title="3-30 letters, digits, _ or ." required></label>
<label>Email<input name="email" type="email" autocomplete="email" required></label>
<label>Password<input name="password" type="password" autocomplete="new-password" minlength="8" required></label>
<p class="err" id="err"></p><button class="primary">Create account</button></form>
<script>
document.getElementById('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const r = await fetch('/api/auth/sign-up/email', {method:'POST', headers:{'content-type':'application/json'},
    body: JSON.stringify({name: fd.get('name'), username: fd.get('username'), email: fd.get('email'), password: fd.get('password')})});
  if (r.ok) location.href = '/device' + (${JSON.stringify(code)} ? '?code=' + encodeURIComponent(${JSON.stringify(code)}) : '');
  else document.getElementById('err').textContent = (await r.json().catch(() => ({}))).message || 'Could not create the account';
});
</script>`;
}

const CONNECT = { heading: "Connect a device", text: "Enter the code the app or terminal shows you." };

function codeForm(error?: string): string {
  return `<form method="get" action="/device"><label>Code<input name="code" placeholder="XXXX-XXXX" autocomplete="off" required></label>
${error ? `<p class="err">${esc(error)}</p>` : ""}<button class="primary">Continue</button></form>`;
}

function sameOrigin(event: H3Event): boolean {
  const origin = event.req.headers.get("origin") ?? event.req.headers.get("referer");
  if (!origin) return false;
  try {
    const o = new URL(origin).origin;
    return o === new URL(config().publicUrl).origin || o === event.url.origin;
  } catch {
    return false;
  }
}

export default defineHandler(async (event) => {
  const principal = await getPrincipal(event);
  const session = principal?.via === "session" ? principal : undefined;
  const queryCode = event.url.searchParams.get("code") ?? "";
  const rawReturn = event.url.searchParams.get("return");
  // Only same-origin destinations explicitly allowed by safeReturnTo.
  const returnTo = rawReturn && safeReturnTo(rawReturn) === rawReturn && !rawReturn.startsWith("/device") ? rawReturn : "";

  if (event.req.method === "GET" && returnTo.startsWith("/telegram/") && event.url.hostname === "127.0.0.1") {
    const login = new URL(config().publicUrl + "/device");
    if (login.protocol === "http:" && login.hostname === "localhost") {
      login.searchParams.set("return", returnTo);
      return new Response(null, { status: 303, headers: { location: login.href, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
    }
  }

  // Signed in, but the second factor is owed: nothing else on this page until it is given.
  if (!session && event.req.headers.get("cookie")) {
    const pending = await getAuth().api.getSession({ headers: event.req.headers }).catch(() => null);
    if (pending?.user && (pending.session as { mfaPending?: boolean }).mfaPending) {
      const enrolled = await hasFactor(pending.user.id);
      const text = enrolled ? "Enter the code from your authenticator app." : "Your organization requires a second factor. Scan this with an authenticator app, or type the key under the code into it.";
      return page("Two-factor sign-in", { heading: enrolled ? "Two-factor sign-in" : "Set up two-factor sign-in", text, body: mfaForm(afterSignIn(queryCode, returnTo), enrolled) });
    }
  }

  if (event.req.method === "POST") {
    if (!session) return page("Sign in", { ...SIGN_IN, body: await signInBody("", "") }, 401);
    if (!sameOrigin(event)) return page("Error", { heading: "Request rejected", text: "Cross-origin form submission." }, 403);
    const form = new URLSearchParams(await event.req.text());
    const code = form.get("code") ?? "";
    const approve = form.get("action") === "approve";
    const ok = await decideDeviceAuthorization(code, session.user.id, approve);
    if (!ok) return page("Expired", { ...CONNECT, body: codeForm("This code is invalid or has expired.") }, 400);
    await record({ action: approve ? "device.approve" : "device.deny", actor: { id: session.user.id, label: session.user.email }, target: { type: "device" } });
    return page(
      approve ? "Approved" : "Denied",
      approve
        ? {
            heading: "Device connected",
            text: "You can close this tab once the app opens.",
            body: `<a class="btn" id="open" href="harness://focus">Open Harness</a>
<script>document.getElementById('open').click()</script>`,
          }
        : { heading: "Request denied", text: "The device was not connected." },
    );
  }

  const code = queryCode;
  if (!session && !(await hasUsers())) return page("Set up", { ...SETUP, body: setupForm(code) });
  if (!session) return page("Sign in", { ...(returnTo ? SIGN_IN_WEB : SIGN_IN), body: await signInBody(code, returnTo) });
  if (returnTo) return new Response(null, { status: 303, headers: { location: returnTo, "cache-control": "no-store" } });
  if (!code) return page("Connect a device", { ...CONNECT, body: codeForm() });
  const pending = await findPendingByUserCode(code);
  if (!pending) return page("Expired", { ...CONNECT, body: codeForm("This code is invalid or has expired.") }, 400);
  return page(
    "Approve device",
    {
      heading: "Connect this device?",
      text: `Signed in as ${esc(session.user.email)}. Check that the code matches the one in the app, and approve only if you started this yourself.`,
      body: `<div class="code">${esc(pending.userCode)}</div>
<dl><dt>Device</dt><dd>${esc(pending.deviceName)}</dd><dt>Client</dt><dd>${esc(pending.clientName)}</dd>
<dt>System</dt><dd>${esc([pending.os, pending.arch].filter(Boolean).join(" / "))}</dd></dl>
<form method="post" action="/device"><input type="hidden" name="code" value="${esc(pending.userCode)}">
<div class="row"><button name="action" value="deny">Deny</button><button class="primary" name="action" value="approve">Approve</button></div></form>`,
    },
  );
});
