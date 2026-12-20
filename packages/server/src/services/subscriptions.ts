import { createHash, randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "../db/index.ts";
import { config } from "../env.ts";
import { decryptSecret, deriveKey, encryptSecret } from "../lib/crypto.ts";
import { ApiError } from "../lib/errors.ts";
import type { PublicUser } from "./devices.ts";
import { serverPolicyFor } from "./managed-policy.ts";

const HF = "https://huggingface.co";
const TTL = 300_000;
const random = () => randomBytes(32).toString("base64url");
const plans = {
  huggingface: { name: "Hugging Face", issuer: HF, type: "openai-chat", baseUrl: "https://router.huggingface.co/v1", path: "/api/subscriptions/callback" },
} as const;
type Plan = keyof typeof plans;
type Grant = { client: string; access: string; refresh?: string; expires: number; scope: string };
type Attempt = { plan: Plan; user: string; state: string; verifier: string; nonce: string; expires: number; client: string; redirect: string };

function denied(): never {
  throw new ApiError("failed_precondition", "Reconnect the subscription in Models");
}

/** Only offer sign-in methods whose registered callback can reach this host. */
export async function subscriptionOptions(user: PublicUser) {
  const url = new URL(config().publicUrl);
  const disabled = (await serverPolicyFor(user)).personalProvidersDisabled;
  return {
    huggingface: !disabled && (url.protocol === "https:" || !!process.env.HARNESS_HF_CLIENT_ID && ["localhost", "127.0.0.1"].includes(url.hostname)),
    disabled,
  };
}

/** Bind the proof key and the account to a short-lived, HttpOnly browser transaction. */
export async function startSubscription(user: PublicUser, id: string) {
  if (id !== "huggingface") return denied();
  if (!(await subscriptionOptions(user))[id]) return denied();
  const client = process.env.HARNESS_HF_CLIENT_ID || new URL("/.well-known/oauth-cimd", config().publicUrl).href;
  const redirect = new URL(plans[id].path, config().publicUrl).href;
  const attempt: Attempt = { plan: id, user: user.id, state: random(), nonce: random(), verifier: random(), expires: Date.now() + TTL, client, redirect };
  const url = new URL(HF + "/oauth/authorize");
  url.search = new URLSearchParams({
    client_id: client, redirect_uri: redirect, response_type: "code", state: attempt.state, nonce: attempt.nonce,
    code_challenge_method: "S256", code_challenge: createHash("sha256").update(attempt.verifier).digest("base64url"),
    scope: "openid profile inference-api",
  }).toString();
  return { url: url.href, cookie: encryptSecret(JSON.stringify(attempt), user.id, deriveKey("subscription-attempt")) };
}

async function exchange(client: string, form: Record<string, string>, previous?: Grant) {
  const response = await fetch(HF + "/oauth/token", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(20_000),
    body: new URLSearchParams({ ...form, client_id: client }),
  });
  if (!response.ok) return denied();
  const token = await response.json();
  const scope = token.scope ?? previous?.scope ?? "";
  const refresh = token.refresh_token || previous?.refresh;
  const lifetime = Number(token.expires_in);
  if (!token.access_token || typeof token.access_token !== "string") return denied();
  if (scope && !scope.split(" ").includes("inference-api")) return denied();
  if (token.expires_in != null && !(lifetime > 0)) return denied();
  const grant: Grant = { client, access: token.access_token, refresh, scope, expires: lifetime ? Date.now() + lifetime * 1000 : 0 };
  return { grant };
}

function seal(user: string, id: string, grant: Grant) {
  return encryptSecret(JSON.stringify(grant), id, deriveKey("subscription:" + user));
}

/** Validate the callback, exchange its code and bind the encrypted grant to one provider. */
export async function finishSubscription(user: PublicUser, cookie: string, callback: URL, id: string) {
  const a: Attempt = JSON.parse(decryptSecret(cookie, user.id, deriveKey("subscription-attempt")));
  const query = callback.searchParams;
  if (a.plan !== "huggingface") return denied();
  const plan = plans[a.plan];
  const code = query.get("code");
  if (!code || query.has("error") || a.user !== user.id || a.expires <= Date.now() || a.state !== query.get("state")
    || callback.pathname !== plan.path || (query.has("iss") && query.get("iss") !== plan.issuer)
    || !(await subscriptionOptions(user))[a.plan]) return denied();
  const client = a.client;
  if (!client) return denied();
  const { grant } = await exchange(client, {
    grant_type: "authorization_code", code, code_verifier: a.verifier, redirect_uri: a.redirect,
  });
  return { presetId: "oauth-" + a.plan, displayName: plan.name, type: plan.type, baseUrl: plan.baseUrl, apiKeyEnc: seal(user.id, id, grant) };
}

const refreshing = new Map<string, Promise<string>>();

/** Resolve only the access token for the fixed endpoint. Serialize rotating refresh grants. */
export async function subscriptionAccess(row: typeof schema.provider.$inferSelect): Promise<string> {
  if (row.presetId !== "oauth-huggingface") return denied();
  const plan = "huggingface";
  const owner = row.ownerUserId;
  if (!owner || !row.apiKeyEnc || row.baseUrl !== plans[plan].baseUrl || row.type !== plans[plan].type || row.headersEnc) return denied();
  const grant: Grant = JSON.parse(decryptSecret(row.apiKeyEnc, row.id, deriveKey("subscription:" + owner)));
  if (!grant.expires || grant.expires > Date.now() + 60_000) return grant.access;
  const current = refreshing.get(row.id);
  if (current) return current;
  const refresh = getDb().transaction(async tx => {
    const table = schema.provider;
    const [latest] = await tx.select().from(table).where(and(eq(table.id, row.id), eq(table.ownerUserId, owner))).for("update");
    if (!latest?.apiKeyEnc) return denied();
    if (latest.apiKeyEnc !== row.apiKeyEnc) {
      const next: Grant = JSON.parse(decryptSecret(latest.apiKeyEnc, row.id, deriveKey("subscription:" + owner)));
      return next.access;
    }
    if (!grant.refresh) return denied();
    const next = await exchange(grant.client, { grant_type: "refresh_token", refresh_token: grant.refresh }, grant);
    await tx.update(table).set({ apiKeyEnc: seal(owner, row.id, next.grant) }).where(eq(table.id, row.id));
    return next.grant.access;
  }).finally(() => refreshing.delete(row.id));
  refreshing.set(row.id, refresh);
  return refresh;
}
