import { randomBytes } from "node:crypto";
import { translate } from "../apps/locale.ts";
import type { ServerBranding } from "../gen/harness/auth/v1/directory_pb.ts";
import { resolveServerPalette } from "../services/branding.ts";
import { PAGE_THEME } from "./page-theme.ts";
import { esc } from "./result-page.ts";
import { WORDMARK_SVG } from "./wordmark.ts";

function presentation(brand: ServerBranding, kind: "light" | "dark") {
  const colors = resolveServerPalette(brand, kind);
  const logo = brand[`${kind}LongLogo`] || brand[`${kind}ShortLogo`] || brand.logoDataUrl;
  const name = esc(brand.name || "Harness");
  const mark = logo ? `<img src="${esc(logo)}" alt="${name}" height="${brand.logoHeight}">` : WORDMARK_SVG;
  const label = !brand[`${kind}LongLogo`] && brand.name ? `<span>${name}</span>` : "";
  const tokens = ["ground", "strong", "text", "accent", "on-accent"] as const;
  return {
    css: tokens.map(key => `--color-${key}:${colors[key]};`).join("") + `--radius-control:${colors.radius}px;`,
    logo: `<div class="brand ${kind}">${mark}${label}</div>`,
  };
}

/** Render the authenticated handoff. Keep a clickable HTTPS link if the browser blocks the native scheme. */
export function telegramReturnPage(brand: ServerBranding, locale: string, url?: string) {
  const nonce = randomBytes(18).toString("base64");
  const light = presentation(brand, "light");
  const dark = presentation(brand, "dark");
  const t = translate(locale);
  const title = url ? t("returnTitle") : t("returnDenied");
  const html = `<!doctype html>
<html lang="${esc(locale)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · ${esc(brand.name || "Harness")}</title>
<style nonce="${nonce}">
${PAGE_THEME}
:root{${light.css}}
body{margin:0;display:grid;place-items:center;min-height:100vh;background:var(--color-ground);color:var(--color-text);font:13px/1.6 var(--font-sans);-webkit-font-smoothing:antialiased}
main{width:min(420px,calc(100% - 40px))}
.brand{display:flex;align-items:center;gap:10px;color:var(--color-strong);font-weight:600;overflow-wrap:anywhere}
.brand img,.wordmark{max-width:100%;object-fit:contain}.wordmark{height:22px;width:auto}
.dark{display:none}
@media(prefers-color-scheme:dark){:root{${dark.css}}.light{display:none}.dark{display:flex}}
h1{margin:16px 0 6px;font-size:17px;line-height:1.4;color:var(--color-strong);font-weight:600}
p{margin:0}
a{display:flex;align-items:center;justify-content:center;margin-top:24px;height:36px;border-radius:var(--radius-control);background:var(--color-accent);color:var(--color-on-accent);text-decoration:none;font-size:12.5px}
a:hover{filter:brightness(1.1)}
</style></head><body><main>${light.logo}${dark.logo}
<h1>${esc(title)}</h1><p>${esc(url ? t("returnHint") : t("returnRetry"))}</p>
${url ? `<a id="telegram" href="${esc(url)}">${esc(t("openTelegram"))}</a>
<script nonce="${nonce}">
const link = new URL(document.getElementById("telegram").href)
const params = new URLSearchParams({ domain: link.pathname.slice(1), start: link.searchParams.get("start") })
location.replace("tg://resolve?" + params)
</script>` : ""}
</main></body></html>`;
  return new Response(html, {
    status: url ? 200 : 403,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-frame-options": "DENY",
      "content-security-policy": `default-src 'none'; img-src data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'`,
    },
  });
}
