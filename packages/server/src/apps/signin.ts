import sharp from "sharp";
import { themeById, type ThemeKind } from "../../../legacy/web/app/themes/index.ts";
import type { ServerBranding } from "../gen/harness/auth/v1/directory_pb.ts";
import { SYMBOL_PATHS } from "../lib/branding.ts";
import { translate } from "./locale.ts";

const BANNER_WIDTH = 640;
const BANNER_HEIGHT = 216;
const LOGO_SIZE = 68;

function palette(brand: ServerBranding, kind: ThemeKind) {
  const id = brand[`${kind}Theme`];
  const base = themeById(id, kind);
  const tokens = { ...base.tokens };
  let radius = base.radius?.control;
  for (const source of brand.customThemes) {
    const theme = JSON.parse(source);
    if (theme.kind !== kind || theme.id !== id) continue;
    // Branding validates the published colors. Only consume tokens used by this surface.
    for (const key of ["ground", "line", "raised", "strong", "muted", "accent"] as const) {
      tokens[key] = theme.tokens[key] ?? tokens[key];
    }
    radius = theme.radius?.control;
    break;
  }
  const pixels = typeof radius === "string" && /^\d+(?:\.\d+)?px$/.test(radius) ? Number.parseFloat(radius) : 0;
  return { ...tokens, radius: Math.min(55, pixels * 2) };
}

async function banner(brand: ServerBranding, kind: ThemeKind) {
  const colors = palette(brand, kind);
  const logo = brand[`${kind}ShortLogo`] || brand.logoDataUrl;
  let mark = `<g transform="translate(146 85) scale(.293)">${SYMBOL_PATHS.replaceAll("var(--color-accent)", colors.accent)}</g>`;
  if (logo) {
    try {
      const image = await sharp(Buffer.from(logo.slice(logo.indexOf(",") + 1), "base64"), { limitInputPixels: 256 * 256 })
        .resize(LOGO_SIZE, LOGO_SIZE, { fit: "inside" })
        .png({ palette: true, colors: 64 })
        .toBuffer();
      mark = `<image x="146" y="74" width="68" height="68" xlink:href="data:image/png;base64,${image.toString("base64")}"/>`;
    } catch {
      // A damaged uploaded image must not block sign-in.
      console.warn("[chat apps] Could not decode short logo");
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${BANNER_WIDTH}" height="${BANNER_HEIGHT}" viewBox="0 0 ${BANNER_WIDTH} ${BANNER_HEIGHT}">
<rect width="640" height="216" fill="${colors.ground}"/>
<g fill="${colors.raised}" stroke="${colors.line}" stroke-width="2">
<rect x="125" y="53" width="110" height="110" rx="${colors.radius}"/><rect x="405" y="53" width="110" height="110" rx="${colors.radius}"/>
<path d="M236 108h46m76 0h46"/></g>${mark}
<g transform="translate(296 84) scale(2)" stroke="${colors.muted}" stroke-width="1.7" stroke-linecap="round" fill="none">
<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></g>
<g transform="translate(428 76) scale(2)"><circle cx="16" cy="16" r="16" fill="${colors.strong}"/>
<path fill="${colors.raised}" d="M7 15.2 23 9c1.1-.4 1.5.1 1.3 1.3l-2.5 12.3c-.2 1.1-.9 1.3-1.8.7l-6.2-4.6c-.4-.3-.4-.7 0-1.1l6.4-5.8c.4-.4.1-.6-.4-.3l-8 5.1c-.6.4-1.1.4-1.7.2L7 15.9q-1-.3 0-.7"/></g></svg>`;
}

/** Build both Telegram presentations from one snapshot of the published server identity. */
export async function createSignInCard(brand: ServerBranding, locale?: string) {
  const [dark, light] = await Promise.all([banner(brand, "dark"), banner(brand, "light")]);
  const html = `<style>body{margin:0}svg{display:block;width:100%;height:auto}svg+svg{display:none}
@media(prefers-color-scheme:dark){svg:first-of-type{display:none}svg+svg{display:block}}</style>${light}${dark}`;
  return {
    html,
    caption: translate(locale)("signInHint"),
    // Telegram doesn't disclose the recipient's color scheme for static photos.
    photo: () => sharp(Buffer.from(dark)).png().toBuffer(),
  };
}
