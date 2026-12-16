import { create } from "@bufbuild/protobuf";
import { eq } from "drizzle-orm";
import { ensureDb, getDb, schema } from "../db/index.ts";
import { ServerBrandingSchema, type ServerBranding } from "../gen/harness/auth/v1/directory_pb.ts";
import { ApiError } from "../lib/errors.ts";
import { parseAvatar } from "./account.ts";

const BRANDING_KEY = "server.branding";
const BRANDING_NAME_LIMIT = 64;
const DEFAULT_LOGO_HEIGHT = 16;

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
  const value = {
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
