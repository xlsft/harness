/**
 * The token a published page uses for its `window.harness` data calls. The page runs in an opaque origin with no
 * cookies and no app storage, so it cannot present a normal session; instead the page that core served carries this
 * signed, short-lived token naming the artifact and the active audience and viewer. The data route re-checks that the user may
 * still read the artifact, so taking sharing back also takes the data away.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { deriveKey } from "./crypto.ts";

/** Server-issued authority for one artifact and one visibility context. */
export interface DataToken {
  artifactId: string;
  subject: string;
  visibility: "private" | "shared" | "public";
  canWrite: boolean;
  // Unix seconds.
  expiresAt: number;
}

const DEFAULT_TTL_SECONDS = 12 * 60 * 60;

function mac(payload: string): string {
  return createHmac("sha256", deriveKey("artifact-data")).update(payload).digest("base64url");
}

/** Sign a scoped viewer or browser identity for a limited number of seconds. */
export function mintDataToken(artifactId: string, visibility: DataToken["visibility"], subject: string, ttlSeconds = DEFAULT_TTL_SECONDS): string {
  const payload = Buffer.from(JSON.stringify({
    a: artifactId,
    u: subject,
    v: visibility,
    w: 1,
    e: Math.floor(Date.now() / 1000) + ttlSeconds,
  })).toString("base64url");
  return `${payload}.${mac(payload)}`;
}

/** The token's claims, or undefined when it is malformed, forged or expired. */
export function readDataToken(token: string): DataToken | undefined {
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return undefined;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const want = mac(payload);
  if (sig.length !== want.length) return undefined;
  try {
    if (!timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return undefined;
  } catch {
    return undefined;
  }
  try {
    const raw = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { v?: unknown; a?: unknown; u?: unknown; w?: unknown; e?: unknown };
    if (typeof raw.a !== "string" || !raw.a || typeof raw.u !== "string" || !raw.u) return undefined;
    if (typeof raw.e !== "number" || raw.e <= Date.now() / 1000) return undefined;
    if (raw.v !== "private" && raw.v !== "shared" && raw.v !== "public") return undefined;
    return { artifactId: raw.a, visibility: raw.v, subject: raw.u, canWrite: raw.w === 1, expiresAt: raw.e };
  } catch {
    return undefined;
  }
}
