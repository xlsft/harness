import { randomBytes } from "node:crypto";
import { PAGE_THEME, PAGE_THEME_SCRIPT } from "./page-theme.ts";
/** Small standalone HTML result page for browser redirect targets (OAuth callbacks, app setup). */

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** `bodyHtml` is put in as it is: the caller escapes it. */
export function resultPage(ok: boolean, title: string, message: string, status: number, bodyHtml = ""): Response {
  const nonce = randomBytes(18).toString("base64");
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · xlsft\`s harness</title>
<style nonce="${nonce}">
${PAGE_THEME}
body{font:13px/1.6 var(--font-sans);background:var(--color-ground);color:var(--color-text);margin:0;display:grid;place-items:center;min-height:100vh;padding:16px;box-sizing:border-box;-webkit-font-smoothing:antialiased}
main{max-width:420px;width:100%}
h1{font-size:17px;line-height:1.4;font-weight:600;margin:0 0 6px;color:${ok ? "var(--color-ok)" : "var(--color-bad)"}}p{color:var(--color-muted);margin:0}
a{color:inherit}dl{display:grid;grid-template-columns:auto 1fr;gap:4px 16px;margin:16px 0;font-size:12px}dt{color:var(--color-muted)}dd{margin:0;overflow-wrap:anywhere}
pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:11.5px}summary{cursor:pointer;color:var(--color-muted)}
</style><script nonce="${nonce}">${PAGE_THEME_SCRIPT}</script></head><body><main><h1>${esc(title)}</h1><p>${esc(message)}</p>${bodyHtml}</main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-frame-options": "DENY",
      "content-security-policy": `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'`,
    },
  });
}
