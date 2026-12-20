import { PAGE_THEME } from "../http/page-theme.ts";
import { SYMBOL_SVG } from "../http/wordmark.ts";
import { translate } from "./locale.ts";

/** Render the public sign-in prompt. Only the native button receives the one-time URL. */
export function signInWidget(locale?: string) {
  const t = translate(locale);
  return `<style>${PAGE_THEME}
body{margin:0;background:var(--color-ground);color:var(--color-text);font:14px/1.5 var(--font-sans)}
header{display:flex;align-items:center;gap:10px;padding:16px 18px;border-bottom:1px solid var(--color-line);color:var(--color-strong);font-weight:600;font-size:16px}
header svg{width:27px;height:18px}
header svg:last-child{margin-left:auto;width:16px;color:var(--color-muted)}
p{margin:0;padding:15px 18px 19px}
</style><header>${SYMBOL_SVG}Harness
<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
<rect x="2.5" y="7" width="11" height="8" rx="1.5"/><path d="M5 7V4a3 3 0 0 1 6 0v3M8 10v2"/></svg>
</header><p>${t("signInHint")}</p>`;
}
