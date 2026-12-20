import { themeById, type ThemeKind } from "../../../legacy/web/app/themes/index.ts";
import { create } from "@bufbuild/protobuf";
import { eq } from "drizzle-orm";
import { ensureDb, getDb, schema } from "../db/index.ts";
import { ServerBrandingSchema, type ServerBranding } from "../gen/harness/auth/v1/directory_pb.ts";
import { ApiError } from "../lib/errors.ts";
import { parseAvatar } from "./account.ts";

const THEME_LIMIT = 32;
const THEME_BYTES = 16 * 1024;
const BRANDING_KEY = "server.branding";
const BRANDING_NAME_LIMIT = 64;
const DEFAULT_LOGO_HEIGHT = 16;

/** Resolve published theme colors and control radius in CSS pixels for server-rendered surfaces. */
export function resolveServerPalette(brand: ServerBranding, kind: ThemeKind) {
  const id = brand[`${kind}Theme`];
  const base = themeById(id, kind);
  const tokens = { ...base.tokens };
  let radius = base.radius?.control;
  for (const source of brand.customThemes) {
    const theme = JSON.parse(source);
    if (theme.kind !== kind || theme.id !== id) continue;
    // Branding validates the published colors. Only consume tokens used by this surface.
    for (const key of ["ground", "line", "raised", "strong", "muted", "accent", "text", "on-accent"] as const) {
      tokens[key] = theme.tokens[key] ?? tokens[key];
    }
    radius = theme.radius?.control;
    break;
  }
  const pixels = typeof radius === "string" && /^\d+(?:\.\d+)?px$/.test(radius) ? Number.parseFloat(radius) : 0;
  return { ...tokens, radius: pixels };
}

/** @returns The shared server identity or the built-in defaults. */
export async function getBranding() {
  await ensureDb();
  const row = await getDb().query.setting.findFirst({ where: eq(schema.setting.key, BRANDING_KEY) });
  const identity = create(ServerBrandingSchema, row?.value as ServerBranding | undefined);
  identity.logoHeight ||= DEFAULT_LOGO_HEIGHT;
  return identity;
}

/**
 * @param request Server identity selected by an administrator. Empty fields restore defaults.
 * @returns The normalized values saved for all users.
 */
export async function setBranding(request: ServerBranding) {
  const name = request.name.trim();
  if (name.length > BRANDING_NAME_LIMIT || /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(request.name)) {
    throw new ApiError("invalid_request", "Use a single line of up to 64 characters for the server name");
  }
  if (request.logoHeight && (request.logoHeight < 12 || request.logoHeight > 32)) {
    throw new ApiError("invalid_request", "Logo height must be between 12 and 32 pixels");
  }
  validateThemes(request);
  const value = {
    lightTheme: request.lightTheme,
    darkTheme: request.darkTheme,
    customThemes: request.customThemes,
    logoHeight: request.logoHeight || DEFAULT_LOGO_HEIGHT,
    name,
    logoDataUrl: parseLogo(request.logoDataUrl),
    darkShortLogo: parseLogo(request.darkShortLogo),
    darkLongLogo: parseLogo(request.darkLongLogo),
    lightShortLogo: parseLogo(request.lightShortLogo),
    lightLongLogo: parseLogo(request.lightLongLogo),
  };
  await ensureDb();
  const fields = { value, updatedAt: new Date() };
  await getDb().insert(schema.setting).values({ key: BRANDING_KEY, ...fields })
    .onConflictDoUpdate({ target: schema.setting.key, set: fields });
  return create(ServerBrandingSchema, fields.value);
}

function parseLogo(data: string) {
  if (!data) return "";
  try {
    return parseAvatar(data);
  } catch (cause) {
    if (!(cause instanceof ApiError)) throw cause;
    throw new ApiError("invalid_request", "Use a PNG, JPEG or WebP logo up to 256 × 256 pixels and 200 KB");
  }
}

function validateThemes(request: ServerBranding) {
  const invalid = new ApiError("invalid_request", "Invalid server theme");
  if (request.customThemes.length > THEME_LIMIT) throw invalid;
  const kinds = new Map<string, string>();
  for (const source of request.customThemes) {
    if (Buffer.byteLength(source) > THEME_BYTES) throw invalid;
    let theme;
    try {
      theme = JSON.parse(source);
    } catch {
      throw invalid;
    }
    if (typeof theme?.id !== "string" || !/^server-[a-z0-9-]{1,80}$/.test(theme.id) || kinds.has(theme.id)
      || !["light", "dark"].includes(theme.kind) || typeof theme.name !== "string" || !theme.name.trim() || theme.name.length > 100
      || typeof theme.tokens?.ground !== "string" || !Object.values(theme.tokens).every(color =>
        typeof color === "string" && /^#(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})$/i.test(color))) throw invalid;
    kinds.set(theme.id, theme.kind);
  }
  for (const kind of ["light", "dark"] as const) {
    const id = request[`${kind}Theme`];
    if (!id) continue;
    if (id.startsWith("server-") ? kinds.get(id) !== kind : !/^[a-z0-9-]{1,80}$/.test(id) || !id.endsWith(`-${kind}`)) throw invalid;
  }
}
