import { ARTIFACT_THEME } from "./artifact-theme.ts";
/**
 * @param method Browser navigation or header probe.
 * @param expired Whether a single-use launch needs to be renewed.
 * @returns A private error page that discloses no artifact or account metadata.
 */
export function renderArtifactDenied(method: string, expired: boolean): Response {
  const title = expired ? "This link has expired" : "Access required";
  const hint = expired
    ? "Open this artifact again from Harness to get a fresh link."
    : "Open this artifact from the right account in Harness, or ask the owner to share it with you.";
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>403 · ${title} · Harness</title>
<style>
${ARTIFACT_THEME}
body{margin:0;background:var(--color-ground);color:var(--color-text);font:14px/1.65 var(--font-sans)}
main{box-sizing:border-box;min-height:100dvh;display:grid;place-content:center;justify-items:center;padding:32px 20px;text-align:center}
svg{color:var(--color-accent);width:112px;height:auto;margin-bottom:20px}
small{font:600 12px var(--font-sans);color:var(--color-accent);letter-spacing:.1em}
h1{color:var(--color-strong);font-size:clamp(21px,5vw,28px);letter-spacing:-.035em;line-height:1.2;margin:10px 0}
p{max-width:40ch;text-wrap:balance;color:var(--color-muted);margin:0 0 24px}
a{background:var(--color-strong);color:var(--color-ground);font-weight:550;font-size:14px;padding:8px 18px;border-radius:var(--radius-control);text-decoration:none}
a:hover{opacity:.86}
</style></head><body><main>
<svg viewBox="0 0 112 94" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true">
<circle cx="56" cy="47" r="45" fill="currentColor" fill-opacity=".06" stroke-opacity=".12"/>
<rect x="28" y="16" width="44" height="46" rx="9" stroke-opacity=".35"/>
<rect x="40" y="30" width="44" height="46" rx="9" fill="var(--color-ground)"/>
<path d="M55 49v-4a7 7 0 0 1 14 0v4"/><rect x="50" y="49" width="24" height="17" rx="4" fill="currentColor"/>
<path d="M62 56v4" stroke="var(--color-ground)" stroke-linecap="round"/></svg>
<small>HARNESS · 403</small><h1>${title}</h1><p>${hint}</p><a href="view">Try again</a>
</main></body></html>`;
  return new Response(method === "HEAD" ? null : html, {
    status: 403,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-robots-tag": "noindex",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    },
  });
}
