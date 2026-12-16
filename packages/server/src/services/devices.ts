/**
 * Device flow and device/access tokens (docs/protocol/auth.md). Transport-agnostic:
 * every function takes plain values and returns plain objects or throws ApiError.
 */
import { and, eq, gt, isNull, lt } from "drizzle-orm";
import { ensureDb, getDb, schema } from "../db/index.ts";
import { config } from "../env.ts";
import { ApiError } from "../lib/errors.ts";
import { newId, newToken, newUserCode, normalizeUserCode, sha256 } from "../lib/ids.ts";
import { deviceBlockedByPolicy } from "../auth/mfa.ts";
import { assertMayGrant, can, normalizeRole, type Role } from "../auth/roles.ts";

export const DEVICE_CODE_TTL_SEC = 600;
export const POLL_INTERVAL_SEC = 5;
export const ACCESS_TOKEN_TTL_SEC = 3600;

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface Principal {
  user: PublicUser;
  /** Set when authenticated with an access token. */
  deviceId?: string;
  /** device.kind: set for an always-on host's device, whose rights are narrower (docs/design/hosts.md, decision 8). */
  deviceKind?: string;
  via: "access_token" | "session";
}

export function toPublicUser(u: { id: string; email: string; name: string; role: string | null }): PublicUser {
  return { id: u.id, email: u.email, name: u.name, role: normalizeRole(u.role) };
}

/**
 * Look up the public identity used by administrative queries.
 * @param id Account identifier.
 * @returns The normalized user, or undefined for a missing account.
 */
export async function findPublicUser(id: string): Promise<PublicUser | undefined> {
  await ensureDb();
  const user = await getDb().query.user.findFirst({ where: eq(schema.user.id, id) });
  return user ? toPublicUser(user) : undefined;
}

export type PollStatus = "pending" | "slow_down" | "approved" | "denied" | "expired";

export interface DeviceCredentials {
  device_id: string;
  device_token: string;
  access_token: string;
  access_expires_in: number;
  user: PublicUser;
}

export type PollResult = { status: Exclude<PollStatus, "approved"> } | { status: "approved"; credentials: DeviceCredentials };

// --- 1. POST /api/auth/device/code -------------------------------------------------

export interface DeviceCodeRequest {
  client_version?: string;
  client_name?: string;
  device_name?: string;
  os?: string;
  arch?: string;
  /** A hash of the machine's own id (hex, at most 128 characters); the client sends it, CI does not. */
  fingerprint?: string;
}

/** A fingerprint as the client sends it: a hex hash, or nothing. */
function fingerprintOf(v: unknown): string | null {
  return typeof v === "string" && /^[0-9a-f]{32,128}$/.test(v) ? v : null;
}

export async function startDeviceAuthorization(req: DeviceCodeRequest) {
  await ensureDb();
  const db = getDb();
  const now = Date.now();
  // Opportunistic cleanup of stale requests.
  await db.delete(schema.deviceCode).where(lt(schema.deviceCode.expiresAt, new Date(now - 3600_000)));

  const deviceCode = newToken("hdc");
  let userCode = newUserCode();
  for (let i = 0; i < 5; i++) {
    const clash = await db.query.deviceCode.findFirst({ where: eq(schema.deviceCode.userCode, userCode) });
    if (!clash) break;
    userCode = newUserCode();
  }
  await db.insert(schema.deviceCode).values({
    deviceCodeHash: sha256(deviceCode),
    userCode,
    clientName: clip(req.client_name, 100),
    deviceName: clip(req.device_name, 200) ?? "unknown device",
    os: clip(req.os, 50),
    arch: clip(req.arch, 50),
    fingerprint: fingerprintOf(req.fingerprint),
    status: "pending",
    intervalSec: POLL_INTERVAL_SEC,
    expiresAt: new Date(now + DEVICE_CODE_TTL_SEC * 1000),
    createdAt: new Date(now),
  });
  const base = config().publicUrl;
  return {
    device_code: deviceCode,
    user_code: userCode,
    verification_uri: `${base}/device`,
    verification_uri_complete: `${base}/device?code=${encodeURIComponent(userCode)}`,
    expires_in: DEVICE_CODE_TTL_SEC,
    interval: POLL_INTERVAL_SEC,
  };
}

// --- 2. Browser approval (/device page) ---------------------------------------------

export async function findPendingByUserCode(userCode: string) {
  await ensureDb();
  const row = await getDb().query.deviceCode.findFirst({
    where: eq(schema.deviceCode.userCode, normalizeUserCode(userCode)),
  });
  if (!row || row.status !== "pending" || row.expiresAt.getTime() < Date.now()) return undefined;
  return row;
}

export async function decideDeviceAuthorization(userCode: string, userId: string, approve: boolean): Promise<boolean> {
  const row = await findPendingByUserCode(userCode);
  if (!row) return false;
  await getDb()
    .update(schema.deviceCode)
    .set({ status: approve ? "approved" : "denied", userId })
    .where(and(eq(schema.deviceCode.deviceCodeHash, row.deviceCodeHash), eq(schema.deviceCode.status, "pending")));
  return true;
}

// --- 3. POST /api/auth/device/token --------------------------------------------------

export async function pollDeviceToken(deviceCode: string | undefined, userAgent?: string): Promise<PollResult> {
  if (!deviceCode || typeof deviceCode !== "string") throw new ApiError("invalid_request", "device_code is required");
  await ensureDb();
  const db = getDb();
  const hash = sha256(deviceCode);
  const row = await db.query.deviceCode.findFirst({ where: eq(schema.deviceCode.deviceCodeHash, hash) });
  const now = Date.now();
  if (!row || row.status === "consumed" || row.expiresAt.getTime() < now) return { status: "expired" };
  if (row.status === "denied") return { status: "denied" };

  if (row.status === "pending") {
    const tooFast = row.lastPolledAt && now - row.lastPolledAt.getTime() < row.intervalSec * 1000;
    const intervalSec = tooFast ? row.intervalSec + 5 : row.intervalSec;
    await db
      .update(schema.deviceCode)
      .set({ lastPolledAt: new Date(now), intervalSec })
      .where(eq(schema.deviceCode.deviceCodeHash, hash));
    return { status: tooFast ? "slow_down" : "pending" };
  }

  // approved -> consume exactly once
  const consumed = await db
    .update(schema.deviceCode)
    .set({ status: "consumed" })
    .where(and(eq(schema.deviceCode.deviceCodeHash, hash), eq(schema.deviceCode.status, "approved")))
    .returning();
  if (consumed.length === 0 || !row.userId) return { status: "expired" };

  const u = await db.query.user.findFirst({ where: eq(schema.user.id, row.userId) });
  if (!u || u.banned) return { status: "denied" };

  const deviceToken = newToken("hdt");
  // The same machine signing in again with the same client takes its device back: one machine, one device, and what names
  // the device (its relay hosts, sessions, settings) stays. The old token and its access tokens stop working.
  const same = row.fingerprint
    ? await db.query.device.findFirst({
        where: and(eq(schema.device.userId, u.id), eq(schema.device.fingerprint, row.fingerprint), eq(schema.device.kind, ""), row.clientName ? eq(schema.device.clientName, row.clientName) : isNull(schema.device.clientName)),
        orderBy: (d, { desc }) => [desc(d.lastSeenAt)],
      })
    : undefined;
  const deviceId = same?.id ?? newId("dev");
  if (same) {
    await db.delete(schema.accessToken).where(eq(schema.accessToken.deviceId, same.id));
    await db
      .update(schema.device)
      .set({ name: row.deviceName ?? same.name, os: row.os, arch: row.arch, userAgent: clip(userAgent, 300), tokenHash: sha256(deviceToken), revokedAt: null, lastSeenAt: new Date(now) })
      .where(eq(schema.device.id, same.id));
  } else {
    await db.insert(schema.device).values({
      id: deviceId,
      userId: u.id,
      name: row.deviceName ?? "unknown device",
      clientName: row.clientName,
      os: row.os,
      arch: row.arch,
      userAgent: clip(userAgent, 300),
      fingerprint: row.fingerprint,
      tokenHash: sha256(deviceToken),
      createdAt: new Date(now),
      lastSeenAt: new Date(now),
    });
  }
  const access = await issueAccessToken(deviceId, u.id);
  return {
    status: "approved",
    credentials: {
      device_id: deviceId,
      device_token: deviceToken,
      access_token: access.access_token,
      access_expires_in: access.access_expires_in,
      user: toPublicUser(u),
    },
  };
}

/** A device for an always-on host, with a token nobody has to confirm in a browser: the person asking is signed in already. */
export async function createHostDevice(userId: string, name: string, kind: "host" | "host_worker" | "host_supervisor" | "host_runner" | "host_cloud", clientName: string): Promise<{ deviceId: string; deviceToken: string }> {
  const deviceToken = newToken("hdt");
  const deviceId = newId("dev");
  const now = new Date();
  await getDb().insert(schema.device).values({ id: deviceId, userId, name: clip(name, 200) ?? "host", clientName, kind, tokenHash: sha256(deviceToken), createdAt: now, lastSeenAt: now });
  return { deviceId, deviceToken };
}

/** A new token for a device: the old one and its access tokens stop working. The device, and what names it, stay. */
export async function rotateDeviceToken(deviceId: string): Promise<string> {
  const deviceToken = newToken("hdt");
  const db = getDb();
  await db.update(schema.device).set({ tokenHash: sha256(deviceToken), revokedAt: null }).where(eq(schema.device.id, deviceId));
  await db.delete(schema.accessToken).where(eq(schema.accessToken.deviceId, deviceId));
  return deviceToken;
}

async function issueAccessToken(deviceId: string, userId: string) {
  const token = newToken("hat");
  const now = Date.now();
  const db = getDb();
  await db.delete(schema.accessToken).where(lt(schema.accessToken.expiresAt, new Date(now)));
  await db.insert(schema.accessToken).values({
    tokenHash: sha256(token),
    deviceId,
    userId,
    expiresAt: new Date(now + ACCESS_TOKEN_TTL_SEC * 1000),
    createdAt: new Date(now),
  });
  return { access_token: token, access_expires_in: ACCESS_TOKEN_TTL_SEC };
}

// --- POST /api/auth/device/refresh ---------------------------------------------------

export async function refreshAccessToken(deviceToken: string | undefined) {
  if (!deviceToken || typeof deviceToken !== "string") throw new ApiError("authentication", "device_token is required");
  await ensureDb();
  const db = getDb();
  const dev = await db.query.device.findFirst({ where: eq(schema.device.tokenHash, sha256(deviceToken)) });
  if (!dev || dev.revokedAt) throw new ApiError("authentication", "Device is revoked or unknown");
  const u = await db.query.user.findFirst({ where: eq(schema.user.id, dev.userId) });
  if (!u || u.banned) throw new ApiError("authentication", "User is disabled");
  if (await deviceBlockedByPolicy(u)) throw new ApiError("authentication", "Your organization requires two-factor sign-in. Sign in again to set it up.");
  await db.update(schema.device).set({ lastSeenAt: new Date() }).where(eq(schema.device.id, dev.id));
  return issueAccessToken(dev.id, dev.userId);
}

// --- Bearer authentication -----------------------------------------------------------

const lastSeenWrites = new Map<string, number>();

export async function authenticateAccessToken(token: string): Promise<Principal | undefined> {
  if (!token.startsWith("hat_")) return undefined;
  return authenticateAccessHash(sha256(token));
}

/**
 * Recheck a stored access grant against its current device, user and expiry.
 * @param hash Access token digest from a trusted server record.
 * @returns The current principal while the grant remains valid.
 */
export async function authenticateAccessHash(hash: string): Promise<Principal | undefined> {
  await ensureDb();
  const db = getDb();
  const now = Date.now();
  const [row] = await db
    .select({ device: schema.device, user: schema.user, expiresAt: schema.accessToken.expiresAt })
    .from(schema.accessToken)
    .innerJoin(schema.device, eq(schema.device.id, schema.accessToken.deviceId))
    .innerJoin(schema.user, eq(schema.user.id, schema.accessToken.userId))
    .where(
      and(
        eq(schema.accessToken.tokenHash, hash),
        gt(schema.accessToken.expiresAt, new Date(now)),
        isNull(schema.device.revokedAt),
      ),
    )
    .limit(1);
  if (!row || row.user.banned) return undefined;
  // Throttle last_seen_at writes to once a minute per device.
  if ((lastSeenWrites.get(row.device.id) ?? 0) < now - 60_000) {
    lastSeenWrites.set(row.device.id, now);
    await db.update(schema.device).set({ lastSeenAt: new Date(now) }).where(eq(schema.device.id, row.device.id));
  }
  const user = toPublicUser(row.user);
  // A host acts for its user but administers nothing: a token on a server must not carry an admin's role.
  if (row.device.kind) user.role = "user";
  return { user, deviceId: row.device.id, deviceKind: row.device.kind || undefined, via: "access_token" };
}

// --- GET /api/auth/me, POST /api/auth/device/logout -----------------------------------

export interface DeviceInfo {
  id: string;
  name: string;
  os: string;
  arch: string;
  client_name: string | null;
  created_at: string;
  last_seen_at: string | null;
  /** The device making the call. */
  current: boolean;
}

function deviceInfo(d: typeof schema.device.$inferSelect, currentId?: string): DeviceInfo {
  return {
    id: d.id,
    name: d.name,
    os: d.os ?? "",
    arch: d.arch ?? "",
    client_name: d.clientName ?? null,
    created_at: d.createdAt.toISOString(),
    last_seen_at: d.lastSeenAt ? d.lastSeenAt.toISOString() : null,
    current: !!currentId && d.id === currentId,
  };
}

export async function describePrincipal(p: Principal) {
  let info: DeviceInfo | null = null;
  if (p.deviceId) {
    const d = await getDb().query.device.findFirst({ where: eq(schema.device.id, p.deviceId) });
    if (d) info = deviceInfo(d, p.deviceId);
  }
  return { user: p.user, device: info };
}

/**
 * Active (not revoked) devices of `userId` (default: the caller), most recently seen first.
 * Only admins may list another user's devices.
 */
export async function listDevices(p: Principal, userId?: string): Promise<DeviceInfo[]> {
  const target = userId || p.user.id;
  if (target !== p.user.id && !can(p.user, "users.read")) {
    throw new ApiError("permission", "Your role cannot list other users' devices");
  }
  await ensureDb();
  const rows = await getDb().query.device.findMany({
    where: and(eq(schema.device.userId, target), isNull(schema.device.revokedAt)),
  });
  const seen = (d: typeof schema.device.$inferSelect) => (d.lastSeenAt ?? d.createdAt).getTime();
  return rows.sort((a, b) => seen(b) - seen(a)).map((d) => deviceInfo(d, p.deviceId));
}

/**
 * Revokes a device of the caller (admins: any device). Unknown devices and devices of other
 * users (for non-admins) are NOT_FOUND, so device ids of other users do not leak. The calling device is
 * refused (FAILED_PRECONDITION): revoking it would cut off the very client the request came through, so it
 * signs out with Logout instead.
 */
export async function revokeDeviceFor(p: Principal, deviceId: string): Promise<void> {
  if (!deviceId) throw new ApiError("invalid_request", "device_id is required");
  await ensureDb();
  const d = await getDb().query.device.findFirst({ where: eq(schema.device.id, deviceId) });
  if (!d || (d.userId !== p.user.id && !can(p.user, "users.write"))) throw new ApiError("not_found", "Device not found");
  if (d.userId !== p.user.id) {
    // Another user's device: only with every permission that user's role has (as for AdminService).
    const owner = await getDb().query.user.findFirst({ where: eq(schema.user.id, d.userId), columns: { role: true } });
    assertMayGrant(p.user, normalizeRole(owner?.role));
  }
  if (d.id === p.deviceId) throw new ApiError("failed_precondition", "This is the device you are using; sign out on it instead");
  if (!d.revokedAt) await revokeDevice(deviceId);
}

export async function revokeDevice(deviceId: string): Promise<void> {
  await ensureDb();
  const db = getDb();
  await db.update(schema.device).set({ revokedAt: new Date() }).where(eq(schema.device.id, deviceId));
  await db.delete(schema.accessToken).where(eq(schema.accessToken.deviceId, deviceId));
}

function clip(v: unknown, max: number): string | null {
  if (typeof v !== "string" || !v) return null;
  return v.slice(0, max);
}
