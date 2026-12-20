/**
 * Provider registry. API keys and headers are encrypted at rest (AES-256-GCM).
 *
 * Two scopes:
 *   - global providers (owner_user_id null): managed by admins, their models are offered to everyone
 *     (subject to each model's `roles`);
 *   - personal providers (owner_user_id = a user): added by any signed-in user with their own key; only the
 *     owner sees them, their models and their key hint, and only the owner's requests can use them.
 *
 * Personal providers get a generated id (`u-<random>`, the prefix is reserved: global ids cannot start with
 * it), so ids never collide across users and an id says nothing about another user's providers. They cannot
 * reach private networks (allow_private_network is admin-only), since requests run on the server.
 * Anything that does not belong to the caller's scope answers "not found", never "forbidden", so the
 * existence of another user's provider does not leak.
 *
 * "image" providers serve image generation; "llm" providers serve chat; "classifier" providers are auto-mode decision
 * services (a typed decision model or a policy webhook) that the server-wide decision chain uses, so they are
 * global only and serve no chat models; "search" providers are web search APIs (SearchService), global or personal
 * like LLM providers, with a few plain-text options (result count, safe search, country, language) that their
 * preset declares. A provider may come from a preset (services/presets.ts): the user
 * gives only what the preset asks for and the rest comes from the preset.
 *
 * Keys are write-only everywhere: no API (user or admin) returns a key or anything decryptable; admins see
 * a user's providers with `api_key_set` only and may delete them, but cannot use them (the gateway, slots
 * and the decision chain only accept global providers for anyone but the owner). Personal secrets are
 * encrypted with a per-user data key (secretKey below). This protects against database dumps and against
 * an admin account taken over through the API; it does not protect against someone holding both the
 * server secret (HARNESS_SECRET) and the database.
 */
import { finishSubscription, subscriptionAccess } from "./subscriptions.ts";
import { randomBytes } from "node:crypto";
import type { DeleteProviderRequest } from "../gen/harness/llm/v1/providers_pb.ts";
import { and, asc, eq, inArray, isNull, ne, or } from "drizzle-orm";
import { ensureDb, getDb, schema } from "../db/index.ts";
import type { CloudAuth } from "../gateway/cloud/credentials.ts";
import { decryptSecret, deriveKey, encryptSecret } from "../lib/crypto.ts";
import { can } from "../auth/roles.ts";
import { ApiError } from "../lib/errors.ts";
import { assertResolvesPublic } from "../lib/ssrf.ts";
import { forgetCredential } from "./credentialPool.ts";
import { clearBalanceCache } from "../limits/balance.ts";
import { IMAGE_PROTOCOLS, resolveImageName } from "../images/providers.ts";
import { forgetRateLimits } from "../limits/headers.ts";
import { clearPlanUsageCache } from "../limits/plan-usage.ts";
import { setBalanceEstimate } from "../limits/settings.ts";
import type { PublicUser } from "./devices.ts";
import { cloudBaseUrl, cloudModeOf, CloudOptionProblem, cloudSecretHint, cloudSecretRequired, validateCloudOptions } from "./presets-cloud.ts";
import {
  BUILTIN_SEARCH_ID,
  CLASSIFIER_TYPES,
  LLM_TYPES,
  SEARCH_TYPES,
  billingOf,
  findPreset,
  groupOfType,
  presetOf,
  searchOptionSpecs,
  type Billing,
  type PresetOption,
  type ProviderGroup,
} from "./presets.ts";

/** Types of LLM providers (the gateway adapters). */
export const PROVIDER_TYPES = LLM_TYPES;
export type ProviderType = (typeof PROVIDER_TYPES)[number];

/** Id prefix of personal providers (reserved for them). */
export const PERSONAL_PREFIX = "u-";

/** Decrypted provider, only for use inside the gateway. Never serialize. */
export interface ProviderRuntime {
  id: string;
  /** A classifier provider's type ("decision-model", "decision-http") never reaches the gateway. */
  type: ProviderType;
  kind: ProviderGroup;
  baseUrl: string;
  apiKey?: string;
  /** Enabled credentials in failover order; apiKey is the first. Never serialize. */
  credentials?: ProviderCredentialRuntime[];
  headers: Record<string, string>;
  allowPrivateNetwork: boolean;
  enabled: boolean;
  /** Null for a global provider. */
  ownerUserId: string | null;
  /** Search providers: their options (validated plain text). */
  options: Record<string, string>;
  /** LLM providers: a "plan" provider's requests never cost money (services/presets.ts). */
  billing: Billing;
  /** Cloud platform providers: how requests get their signature or token. Its secret is never `apiKey`. */
  cloud?: CloudAuth;
  /** Set with `cloud`: a secret to keep out of errors and logs. */
  cloudSecret?: string;
  /** The preset it was connected from, if any. */
  presetId?: string | null;
}

export interface ProviderInput {
  id?: string;
  /** Connect a preset: type, kind, name and base URL default to the preset's. */
  preset_id?: string;
  /** Custom providers: "llm" (default) or "classifier". */
  kind?: string;
  type?: string;
  display_name?: string | null;
  base_url?: string;
  api_key?: string | null;
  headers?: Record<string, string> | null;
  allow_private_network?: boolean;
  enabled?: boolean;
  /** Search providers: replaces all options. */
  options?: Record<string, string> | null;
}

/** Whether a patch changes what upstream calls and their derived caches mean. */
export function providerConnectionChanged(input: ProviderInput): boolean {
  return input.type !== undefined || input.base_url !== undefined || input.api_key !== undefined || input.headers !== undefined || input.options !== undefined || input.enabled !== undefined || input.allow_private_network !== undefined;
}

/** Whose providers an operation works on: the global ones (admin) or one user's personal ones. */
export type ProviderOwner = { userId: string } | null;

type Row = typeof schema.provider.$inferSelect;

const ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
/** Headers a provider may not set: they would change how the request is routed or framed. */
const RESERVED_HEADERS = new Set(["host", "content-length", "transfer-encoding", "connection", "upgrade", "te", "trailer", "proxy-authorization"]);
const MAX_PERSONAL_PROVIDERS = 20;

export function publicProvider(r: Row) {
  let headerNames: string[] = [];
  if (r.headersEnc) headerNames = Object.keys(JSON.parse(decryptSecret(r.headersEnc, `${r.id}:headers`, secretKey(r.ownerUserId))));
  return {
    id: r.id,
    scope: r.ownerUserId ? ("personal" as const) : ("global" as const),
    group: r.kind as ProviderGroup,
    preset_id: r.presetId ?? presetOf(r)?.id ?? null,
    billing: billingOf(r),
    type: r.type,
    display_name: r.presetId === "openrouter-decisions" && r.displayName === "OpenRouter decisions" ? presetOf(r)?.display_name ?? r.displayName : resolveImageName(r),
    base_url: r.baseUrl,
    api_key_set: !!r.apiKeyEnc,
    api_key_hint: r.apiKeyHint,
    header_names: headerNames,
    allow_private_network: r.allowPrivateNetwork,
    enabled: r.enabled,
    options: (r.options as Record<string, string> | null) ?? {},
    created_at: r.createdAt.toISOString(),
    updated_at: r.updatedAt.toISOString(),
  };
}
export type PublicProvider = ReturnType<typeof publicProvider>;

function validateHeaders(h: unknown): Record<string, string> {
  if (h === null || h === undefined) return {};
  if (typeof h !== "object" || Array.isArray(h)) throw new ApiError("invalid_request", "headers must be an object");
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(h)) {
    if (!/^[A-Za-z0-9-]+$/.test(k) || typeof v !== "string" || RESERVED_HEADERS.has(k.toLowerCase())) {
      throw new ApiError("invalid_request", `Invalid header ${k}`);
    }
    out[k] = v;
  }
  return out;
}

const COUNTRY_RE = /^[A-Za-z]{2}$/;
const LANGUAGE_RE = /^(all|[A-Za-z]{2,3}(-[A-Za-z0-9]{2,4})?)$/;

/** A search provider's options, checked against what its preset declares; empty values are dropped. */
export function validateOptions(specs: PresetOption[], input: Record<string, string> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, raw] of Object.entries(input ?? {})) {
    const spec = specs.find((o) => o.name === name);
    if (!spec) throw new ApiError("invalid_request", `Unknown option ${name}`);
    const v = typeof raw === "string" ? raw.trim() : "";
    if (!v) continue;
    if (spec.kind === "number") {
      const n = Number(v);
      if (!Number.isInteger(n) || n < (spec.min ?? 1) || n > (spec.max ?? 100)) {
        throw new ApiError("invalid_request", `${spec.label} must be a whole number from ${spec.min ?? 1} to ${spec.max ?? 100}`);
      }
      out[name] = String(n);
    } else if (spec.kind === "select") {
      if (!spec.choices?.some((c) => c.value === v)) throw new ApiError("invalid_request", `${spec.label} must be one of ${spec.choices?.map((c) => c.value).join(", ")}`);
      out[name] = v;
    } else if (name === "country") {
      if (!COUNTRY_RE.test(v)) throw new ApiError("invalid_request", "Country must be a two-letter code");
      out[name] = v.toUpperCase();
    } else if (name === "language") {
      if (!LANGUAGE_RE.test(v)) throw new ApiError("invalid_request", "Language must be a code such as en or pt-BR");
      out[name] = v === "all" ? v : v.toLowerCase();
    } else {
      out[name] = v.slice(0, 64);
    }
  }
  return out;
}

/**
 * Encryption key of a provider's secrets: the server-wide provider key for global providers, a per-user data
 * key (HKDF of HARNESS_SECRET with the owner's id) for personal ones, so a personal row only decrypts as that
 * user's and cannot be moved to another user or scope. With the AAD (`<provider id>:api_key`) a ciphertext
 * is bound to its row as well.
 */
function secretKey(ownerUserId: string | null | undefined): Buffer {
  return deriveKey(ownerUserId ? `provider-key:${ownerUserId}` : "provider-secrets");
}

function hint(key: string): string {
  return key.length > 8 ? `…${key.slice(-4)}` : "…";
}

/** Encrypts a global provider's API key for its row (speech keys, src/speech/store.ts), with the key hint. */
export function encryptGlobalKey(id: string, apiKey: string): { apiKeyEnc: string; apiKeyHint: string } {
  return { apiKeyEnc: encryptSecret(apiKey, `${id}:api_key`, secretKey(null)), apiKeyHint: hint(apiKey) };
}

/**
 * Rows of the "speech" kind hold the speech vendors' keys (SpeechService, src/speech/store.ts); they are not
 * providers of the settings screens' Models list and are left out of every ProviderService view.
 */
const notSpeech = ne(schema.provider.kind, "speech");

/** `u-` plus 10 random lowercase letters and digits. */
function personalId(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  return PERSONAL_PREFIX + [...randomBytes(10)].map((b) => alphabet[b % alphabet.length]).join("");
}

/** Condition selecting the rows of one scope. */
function scopeCond(owner: ProviderOwner) {
  return owner ? eq(schema.provider.ownerUserId, owner.userId) : isNull(schema.provider.ownerUserId);
}

async function findInScope(id: string, owner: ProviderOwner): Promise<Row> {
  await ensureDb();
  const r = await getDb().query.provider.findFirst({ where: and(eq(schema.provider.id, id), scopeCond(owner), notSpeech) });
  if (!r) throw new ApiError("not_found", `Provider ${id} not found`);
  return r;
}

/** Global providers (admin API). */
export async function listProviders() {
  await ensureDb();
  const rows = await getDb().select().from(schema.provider).where(and(isNull(schema.provider.ownerUserId), notSpeech)).orderBy(asc(schema.provider.createdAt));
  return rows.map(publicProvider);
}

/**
 * Providers a user can see: the global ones (all of them for admins, enabled ones for everyone else),
 * then the user's own.
 */
export async function listProvidersForUser(user: PublicUser) {
  await ensureDb();
  const rows = await getDb()
    .select()
    .from(schema.provider)
    .where(and(or(isNull(schema.provider.ownerUserId), eq(schema.provider.ownerUserId, user.id)), notSpeech))
    .orderBy(asc(schema.provider.createdAt));
  const visible = rows.filter((r) => r.ownerUserId || r.enabled || can(user, "providers.write"));
  return [...visible.filter((r) => !r.ownerUserId), ...visible.filter((r) => r.ownerUserId)].map(publicProvider);
}

/** One user's personal providers (admin API: shows key_set / hint only, like every view). */
export async function listUserProviders(userId: string) {
  await ensureDb();
  const rows = await getDb().select().from(schema.provider).where(eq(schema.provider.ownerUserId, userId)).orderBy(asc(schema.provider.createdAt));
  return rows.map(publicProvider);
}

/** A global provider (owner null) or one of the owner's personal providers. */
export async function getProvider(id: string, owner: ProviderOwner = null) {
  return publicProvider(await findInScope(id, owner));
}

/**
 * The provider row a user may read (global and enabled, global for admins, or their own) and whether they
 * may change it (admins: global ones; everyone: their own). Anything else is "not found".
 */
export async function providerForUser(id: string, user: PublicUser): Promise<{ row: Row; owner: ProviderOwner; writable: boolean }> {
  await ensureDb();
  const r = await getDb().query.provider.findFirst({ where: and(eq(schema.provider.id, id), notSpeech) });
  if (r && r.ownerUserId === user.id) return { row: r, owner: { userId: user.id }, writable: true };
  if (r && !r.ownerUserId && (r.enabled || can(user, "providers.write"))) return { row: r, owner: null, writable: can(user, "providers.write") };
  throw new ApiError("not_found", `Provider ${id} not found`);
}

export interface ProviderCredentialRuntime {
  id: string;
  key: string;
}

export interface ProviderCredentialView {
  id: string;
  label: string;
  hint: string;
  enabled: boolean;
  priority: number;
  status: "active" | "standby" | "disabled";
}

type CredentialRow = typeof schema.providerCredential.$inferSelect;
const credentialAad = (id: string) => `credential:${id}:api_key`;
const credentialId = () => `cred_${randomBytes(12).toString("base64url")}`;

async function credentialRows(providerId: string): Promise<CredentialRow[]> {
  await ensureDb();
  return getDb().select().from(schema.providerCredential).where(eq(schema.providerCredential.providerId, providerId)).orderBy(asc(schema.providerCredential.priority), asc(schema.providerCredential.createdAt));
}

function credentialView(rows: CredentialRow[]): ProviderCredentialView[] {
  const active = rows.find((r) => r.enabled)?.id;
  return rows.map((r) => ({ id: r.id, label: r.label, hint: r.keyHint, enabled: r.enabled, priority: r.priority, status: !r.enabled ? "disabled" : r.id === active ? "active" : "standby" }));
}

/** Public key metadata only: neither ciphertext nor plaintext leaves the service. */
export async function listProviderCredentials(providerId: string): Promise<ProviderCredentialView[]> {
  return credentialView(await credentialRows(providerId));
}

async function syncLegacyCredential(providerId: string) {
  const rows = await credentialRows(providerId);
  const active = rows.find((r) => r.enabled);
  await getDb().update(schema.provider).set({ apiKeyEnc: active?.keyEnc ?? null, apiKeyHint: active?.keyHint ?? null }).where(eq(schema.provider.id, providerId));
}

export async function addProviderCredential(providerId: string, input: { api_key: string; label?: string }, owner: ProviderOwner = null) {
  const provider = await findInScope(providerId, owner);
  if (provider.presetId?.startsWith("oauth-")) throw new ApiError("invalid_request", "Reconnect this subscription instead");
  if (presetOf(provider)?.cloud) throw new ApiError("invalid_request", "Cloud providers use one native credential set");
  const key = input.api_key.trim();
  if (!key) throw new ApiError("invalid_request", "api_key is required");
  const rows = await credentialRows(providerId);
  if (rows.length >= 20) throw new ApiError("invalid_request", "At most 20 API keys per provider");
  const id = credentialId();
  const now = new Date();
  await getDb().insert(schema.providerCredential).values({
    id, providerId, label: input.label?.trim().slice(0, 64) ?? "", keyEnc: encryptSecret(key, credentialAad(id), secretKey(provider.ownerUserId)), keyHint: hint(key), keyAad: credentialAad(id),
    priority: rows.length ? Math.max(...rows.map((r) => r.priority)) + 10 : 0, enabled: true, createdAt: now, updatedAt: now,
  });
  await syncLegacyCredential(providerId);
  return listProviderCredentials(providerId);
}

export async function updateProviderCredential(providerId: string, credentialIdValue: string, input: { api_key?: string; label?: string; enabled?: boolean; priority?: number }, owner: ProviderOwner = null) {
  const provider = await findInScope(providerId, owner);
  const row = (await credentialRows(providerId)).find((r) => r.id === credentialIdValue);
  if (!row) throw new ApiError("not_found", "Credential not found");
  const patch: Partial<CredentialRow> = { updatedAt: new Date() };
  if (input.api_key !== undefined) {
    const key = input.api_key.trim();
    if (!key) throw new ApiError("invalid_request", "api_key must not be empty");
    patch.keyEnc = encryptSecret(key, credentialAad(row.id), secretKey(provider.ownerUserId));
    patch.keyHint = hint(key);
    patch.keyAad = credentialAad(row.id);
  }
  if (input.label !== undefined) patch.label = input.label.trim().slice(0, 64);
  if (input.enabled !== undefined) patch.enabled = input.enabled;
  if (input.priority !== undefined) {
    if (!Number.isInteger(input.priority)) throw new ApiError("invalid_request", "priority must be an integer");
    patch.priority = input.priority;
  }
  await getDb().update(schema.providerCredential).set(patch).where(eq(schema.providerCredential.id, row.id));
  await syncLegacyCredential(providerId);
  return listProviderCredentials(providerId);
}

export async function deleteProviderCredential(providerId: string, credentialIdValue: string, owner: ProviderOwner = null) {
  await findInScope(providerId, owner);
  const deleted = await getDb().delete(schema.providerCredential).where(and(eq(schema.providerCredential.id, credentialIdValue), eq(schema.providerCredential.providerId, providerId))).returning({ id: schema.providerCredential.id });
  for (const row of deleted) forgetCredential(row.id);
  await syncLegacyCredential(providerId);
  return listProviderCredentials(providerId);
}

/** Lowercase slug for a derived global id ("My Router!" -> "my-router"). */
function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+|-+$/g, "")
    .slice(0, 48);
}

/** A free global id based on `base` (base, base-2, base-3, ...). */
async function freeGlobalId(base: string): Promise<string> {
  const db = getDb();
  let root = slug(base) || "provider";
  if (root.startsWith(PERSONAL_PREFIX)) root = `p${root}`;
  if (root === BUILTIN_SEARCH_ID) root = `${root}-1`;
  for (let n = 1; n < 100; n++) {
    const id = n === 1 ? root : `${root}-${n}`;
    if (!(await db.query.provider.findFirst({ where: eq(schema.provider.id, id) }))) return id;
  }
  throw new ApiError("invalid_request", "Choose an id");
}

/** Types a custom provider of each group may use (search: SearXNG-compatible instances only). */
const CUSTOM_SEARCH_TYPES = ["searxng"] as const;

function checkType(kind: ProviderGroup, type: string | undefined, custom = false): string {
  const allowed: readonly string[] = kind === "image" ? IMAGE_PROTOCOLS.map(protocol => protocol.id) : kind === "classifier" ? CLASSIFIER_TYPES : kind === "search" ? (custom ? CUSTOM_SEARCH_TYPES : SEARCH_TYPES) : LLM_TYPES;
  if (!type || !allowed.includes(type)) throw new ApiError("invalid_request", `type must be one of ${allowed.join(", ")}`);
  return type;
}

/** Publish a personal subscription after proof of consent. OAuth grants never enter the API key pool. */
export async function connectSubscription(user: PublicUser, cookie: string, callback: URL) {
  await ensureDb();
  const id = personalId();
  const credentials = await finishSubscription(user, cookie, callback, id);
  const db = getDb();
  const existing = await db.select().from(schema.provider).where(scopeCond({ userId: user.id }));
  const previous = existing.find(row => row.presetId === credentials.presetId);
  if (previous) throw new ApiError("invalid_request", "Disconnect the previous subscription first");
  if (existing.length >= MAX_PERSONAL_PROVIDERS) throw new ApiError("invalid_request", "Personal provider limit reached");
  const now = new Date();
  await db.insert(schema.provider).values({
    ...credentials, id, ownerUserId: user.id, kind: "llm", apiKeyHint: "OAuth", createdAt: now, updatedAt: now,
  });
}

export async function createProvider(input: ProviderInput, owner: ProviderOwner = null) {
  await ensureDb();
  const db = getDb();
  const preset = input.preset_id ? findPreset(input.preset_id) : undefined;
  if (input.preset_id && !preset) throw new ApiError("invalid_request", `Unknown preset ${input.preset_id}`);
  if (preset && input.kind && input.kind !== preset.group) throw new ApiError("invalid_request", "Provider group does not match its preset");
  if (preset?.builtin) throw new ApiError("invalid_request", `${preset.display_name} is built in: there is nothing to connect`);
  let kind: ProviderGroup;
  let type: string;
  let baseUrl = input.base_url?.trim();
  let cloudOptions: Record<string, string> | undefined;
  if (preset?.cloud) {
    kind = preset.group;
    type = preset.type;
    try {
      cloudOptions = validateCloudOptions(preset, input.options, !!owner);
      // The endpoint follows from the options. An admin may name another one (a private AWS or Azure endpoint); a personal
      // provider cannot, since that would send its signed requests from the server to anywhere.
      if (owner || !baseUrl) baseUrl = cloudBaseUrl(preset, cloudOptions);
    } catch (e) {
      if (e instanceof CloudOptionProblem) throw new ApiError("invalid_request", e.message);
      throw e;
    }
    if (cloudSecretRequired(preset, cloudModeOf(preset, cloudOptions)) && !input.api_key) {
      throw new ApiError("invalid_request", `${preset.display_name} needs its secret with these credentials`);
    }
    if (input.api_key && preset.cloud.kind === "gcp") checkServiceAccount(input.api_key);
  } else if (preset) {
    kind = preset.group;
    type = preset.type;
    // The URL is the preset's unless the preset asks for it (a local server).
    if (!preset.fields.some((f) => f.name === "base_url") || !baseUrl) baseUrl = preset.base_url;
    if (preset.fields.some((f) => f.name === "api_key" && f.required) && !input.api_key) {
      throw new ApiError("invalid_request", `${preset.display_name} needs an API key`);
    }
  } else {
    if (input.kind && input.kind !== "image" && input.kind !== "llm" && input.kind !== "classifier" && input.kind !== "search") {
      throw new ApiError("invalid_request", 'group must be "image", "llm", "classifier" or "search"');
    }
    kind = (input.kind as ProviderGroup | undefined) || groupOfType(input.type ?? "") || "llm";
    type = checkType(kind, input.type, true);
  }
  if (kind === "classifier" && owner) throw new ApiError("invalid_request", "Classifier providers are server-wide: only admins add them, globally");

  let id: string;
  if (owner) {
    if (input.id !== undefined && input.id !== "") throw new ApiError("invalid_request", "Personal providers get a generated id");
    if (input.allow_private_network) throw new ApiError("invalid_request", "Only global providers may reach private networks");
    const count = (await db.select({ id: schema.provider.id }).from(schema.provider).where(scopeCond(owner))).length;
    if (count >= MAX_PERSONAL_PROVIDERS) throw new ApiError("invalid_request", `At most ${MAX_PERSONAL_PROVIDERS} personal providers`);
    id = personalId();
  } else {
    id = input.id || (await freeGlobalId(preset?.id || input.display_name || type));
    if (!ID_RE.test(id)) throw new ApiError("invalid_request", "id must match [a-z0-9][a-z0-9._-]*");
    if (id.startsWith(PERSONAL_PREFIX)) throw new ApiError("invalid_request", `Ids starting with "${PERSONAL_PREFIX}" are reserved for personal providers`);
    if (id === BUILTIN_SEARCH_ID) throw new ApiError("invalid_request", `The id "${BUILTIN_SEARCH_ID}" is reserved for the built-in search`);
  }
  if (!baseUrl) throw new ApiError("invalid_request", "base_url is required");
  // A local preset connected globally may reach the private network it is meant for.
  const allowPrivate = !owner && (input.allow_private_network === true || !!preset?.local);
  await assertResolvesPublic(baseUrl, allowPrivate);
  if (await db.query.provider.findFirst({ where: eq(schema.provider.id, id) })) {
    throw new ApiError("invalid_request", `Provider ${id} already exists`, { status: 409 });
  }
  const headers = validateHeaders(input.headers);
  const options = cloudOptions ?? (kind === "search" ? validateOptions(searchOptionSpecs({ presetId: preset?.id ?? null, kind, type, baseUrl }), input.options) : {});
  if (!cloudOptions && kind !== "search" && input.options && Object.keys(input.options).length) throw new ApiError("invalid_request", "Only search and cloud providers have options");
  const now = new Date();
  const [row] = await db
    .insert(schema.provider)
    .values({
      id,
      ownerUserId: owner?.userId ?? null,
      kind,
      type,
      presetId: preset?.id ?? null,
      displayName: input.display_name || preset?.display_name || null,
      baseUrl: baseUrl.replace(/\/+$/, ""),
      apiKeyEnc: input.api_key ? encryptSecret(input.api_key, `${id}:api_key`, secretKey(owner?.userId)) : null,
      apiKeyHint: input.api_key ? (preset?.cloud ? cloudSecretHint(preset.cloud.kind, input.api_key) ?? hint(input.api_key) : hint(input.api_key)) : null,
      headersEnc: Object.keys(headers).length ? encryptSecret(JSON.stringify(headers), `${id}:headers`, secretKey(owner?.userId)) : null,
      allowPrivateNetwork: allowPrivate,
      enabled: input.enabled ?? true,
      options: Object.keys(options).length ? options : null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  if (input.api_key && !preset?.cloud) {
    const cid = credentialId();
    await db.insert(schema.providerCredential).values({
      id: cid, providerId: id, label: "", keyEnc: encryptSecret(input.api_key, credentialAad(cid), secretKey(owner?.userId)), keyHint: hint(input.api_key), keyAad: credentialAad(cid), priority: 0, enabled: true, createdAt: now, updatedAt: now,
    });
  }
  return publicProvider(row!);
}

export async function updateProvider(id: string, input: ProviderInput, owner: ProviderOwner = null) {
  const cur = await findInScope(id, owner);
  if (cur.presetId?.startsWith("oauth-") && Object.keys(input).some(key => key !== "enabled" && key !== "display_name" && input[key as keyof ProviderInput] !== undefined)) throw new ApiError("invalid_request", "Subscription credentials and endpoints are fixed");
  if (owner && input.allow_private_network) throw new ApiError("invalid_request", "Only global providers may reach private networks");
  const patch: Partial<Row> = { updatedAt: new Date() };
  if (input.type !== undefined) patch.type = checkType(cur.kind as ProviderGroup, input.type, !presetOf(cur));
  if (input.display_name !== undefined) patch.displayName = input.display_name || null;
  const allowPrivate = input.allow_private_network ?? cur.allowPrivateNetwork;
  if (input.allow_private_network !== undefined) patch.allowPrivateNetwork = allowPrivate;
  if (input.base_url !== undefined || input.allow_private_network === false) {
    const url = input.base_url ?? cur.baseUrl;
    await assertResolvesPublic(url, allowPrivate);
    patch.baseUrl = url.replace(/\/+$/, "");
  }
  const curPreset = presetOf(cur);
  if (input.api_key !== undefined) {
    if (input.api_key && curPreset?.cloud?.kind === "gcp") checkServiceAccount(input.api_key);
    patch.apiKeyEnc = input.api_key ? encryptSecret(input.api_key, `${id}:api_key`, secretKey(cur.ownerUserId)) : null;
    patch.apiKeyHint = input.api_key ? (curPreset?.cloud ? cloudSecretHint(curPreset.cloud.kind, input.api_key) ?? hint(input.api_key) : hint(input.api_key)) : null;
  }
  if (input.headers !== undefined) {
    const headers = validateHeaders(input.headers);
    patch.headersEnc = Object.keys(headers).length ? encryptSecret(JSON.stringify(headers), `${id}:headers`, secretKey(cur.ownerUserId)) : null;
  }
  if (input.enabled !== undefined) patch.enabled = input.enabled;
  if (curPreset?.cloud) {
    if (owner && input.base_url !== undefined) throw new ApiError("invalid_request", "A personal cloud provider's endpoint follows from its options");
    if (input.options !== undefined) {
      try {
        const options = validateCloudOptions(curPreset, input.options, !!owner);
        patch.options = options;
        // An endpoint an admin named stays; one that came from the options follows them.
        const wasDerived = cur.baseUrl === cloudBaseUrl(curPreset, (cur.options as Record<string, string> | null) ?? {});
        if (wasDerived && input.base_url === undefined) patch.baseUrl = cloudBaseUrl(curPreset, options);
      } catch (e) {
        if (e instanceof CloudOptionProblem) throw new ApiError("invalid_request", e.message);
        throw e;
      }
    }
    const mode = cloudModeOf(curPreset, (patch.options as Record<string, string> | undefined) ?? (cur.options as Record<string, string> | null) ?? {});
    const secretLeft = patch.apiKeyEnc !== undefined ? patch.apiKeyEnc : cur.apiKeyEnc;
    if (cloudSecretRequired(curPreset, mode) && !secretLeft) throw new ApiError("invalid_request", `${curPreset.display_name} needs its secret with these credentials`);
  } else if (input.options !== undefined) {
    if (cur.kind !== "search") throw new ApiError("invalid_request", "Only search and cloud providers have options");
    const options = validateOptions(searchOptionSpecs({ ...cur, type: patch.type ?? cur.type }), input.options);
    patch.options = Object.keys(options).length ? options : null;
  }
  const [row] = await getDb().update(schema.provider).set(patch).where(eq(schema.provider.id, id)).returning();
  if (input.api_key !== undefined && !curPreset?.cloud) {
    const rows = await credentialRows(id);
    if (input.api_key) {
      const existing = rows[0];
      const cid = existing?.id ?? credentialId();
      const values = { keyEnc: encryptSecret(input.api_key, credentialAad(cid), secretKey(cur.ownerUserId)), keyHint: hint(input.api_key), keyAad: credentialAad(cid), updatedAt: new Date() };
      if (existing) await getDb().update(schema.providerCredential).set(values).where(eq(schema.providerCredential.id, cid));
      else await getDb().insert(schema.providerCredential).values({ id: cid, providerId: id, label: "", ...values, priority: 0, enabled: true, createdAt: new Date() });
    } else {
      await getDb().delete(schema.providerCredential).where(eq(schema.providerCredential.providerId, id));
      for (const row of rows) forgetCredential(row.id);
    }
    await syncLegacyCredential(id);
  }
  if (providerConnectionChanged(input)) {
    forgetRateLimits(id);
    clearBalanceCache(id);
    clearPlanUsageCache(id);
  }
  return publicProvider(row!);
}

/**
 * Delete a scoped provider and apply only the global model changes confirmed by its administrator.
 * @param id Provider to delete.
 * @param owner Authorized scope, null for an administrator managing global providers.
 * @param request Optional disposition and exact model IDs reviewed in the client.
 * @returns Confirmation after committing the provider and model changes together.
 */
export async function deleteProvider(id: string, owner: ProviderOwner = null, request?: DeleteProviderRequest) {
  await ensureDb();
  const resolution = request?.resolution;
  const target = resolution?.case === "moveModelsTo" ? resolution.value : undefined;
  const confirmed = request?.confirmedModelIds ?? [];
  if (resolution?.case && (owner || !confirmed.length || !resolution.value || target === id)) {
    throw new ApiError("invalid_request", "Invalid provider model action");
  }
  const credentials = await getDb().transaction(async (tx) => {
    // Lock both providers in stable order. The foreign key prevents new models from joining during deletion.
    const providers = await tx.select().from(schema.provider)
      .where(and(inArray(schema.provider.id, target ? [id, target] : [id]), scopeCond(owner), notSpeech))
      .orderBy(asc(schema.provider.id)).for("update");
    const source = providers.find((row) => row.id === id);
    if (!source) throw new ApiError("not_found", `Provider ${id} not found`);
    if (!owner) {
      const models = await tx.select({ id: schema.model.id, kind: schema.model.kind }).from(schema.model)
        .where(eq(schema.model.providerId, id)).for("update");
      if (models.length && !resolution?.case) {
        throw new ApiError("invalid_request", `Provider is used by model ${models[0]!.id}`, { status: 409 });
      }
      const reviewed = new Set(confirmed);
      if (models.length !== confirmed.length || models.some((model) => !reviewed.has(model.id) || model.kind !== "chat")) {
        throw new ApiError("invalid_request", "Provider models changed. Review the list again.", { status: 409 });
      }
      if (target) {
        const destination = providers.find((row) => row.id === target);
        if (!destination?.enabled || source.kind !== "llm" || destination.kind !== "llm") {
          throw new ApiError("invalid_request", "Choose another enabled global model provider");
        }
        await tx.update(schema.model).set({ providerId: target, updatedAt: new Date(), priceChangeHeld: null })
          .where(eq(schema.model.providerId, id));
        await tx.delete(schema.modelNegotiation).where(inArray(schema.modelNegotiation.modelId, confirmed));
      }
    }
    const keys = await tx.select({ id: schema.providerCredential.id }).from(schema.providerCredential)
      .where(eq(schema.providerCredential.providerId, id));
    await tx.delete(schema.provider).where(eq(schema.provider.id, id));
    return keys;
  });
  for (const row of credentials) forgetCredential(row.id);
  forgetRateLimits(id);
  clearBalanceCache(id);
  clearPlanUsageCache(id);
  await setBalanceEstimate(id, undefined);
  return { deleted: true };
}

/**
 * Removes a provider's secrets (API key, header values) from text that may reach clients or logs, such as
 * an upstream error body that echoes the key back.
 */
export function redactSecrets(text: string, p: Pick<ProviderRuntime, "apiKey" | "headers"> & Partial<Pick<ProviderRuntime, "credentials">> & { cloudSecret?: string }): string {
  let out = text;
  for (const s of [p.apiKey, ...(p.credentials ?? []).map((c) => c.key), p.cloudSecret, ...Object.values(p.headers)]) {
    if (s && s.length >= 6) out = out.split(s).join("[redacted]");
  }
  return out;
}

/** A service account file must be one, or the provider would only fail on its first request. */
function checkServiceAccount(text: string) {
  let file: Record<string, unknown> | undefined;
  try {
    file = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // Said below.
  }
  if (!file || file.type !== "service_account" || typeof file.client_email !== "string" || typeof file.private_key !== "string") {
    throw new ApiError("invalid_request", "That is not a service account file: paste the JSON key file Google gave you");
  }
}

export async function loadProviderRuntime(id: string): Promise<ProviderRuntime> {
  await ensureDb();
  const r = await getDb().query.provider.findFirst({ where: eq(schema.provider.id, id) });
  if (!r) throw new ApiError("internal", `Provider ${id} is missing`);
  const preset = presetOf(r);
  const rows = preset?.cloud ? [] : await credentialRows(id);
  const storedSecret = r.presetId?.startsWith("oauth-") ? await subscriptionAccess(r) : (preset?.cloud || !rows.length) && r.apiKeyEnc ? decryptSecret(r.apiKeyEnc, `${r.id}:api_key`, secretKey(r.ownerUserId)) : undefined;
  let secret = storedSecret;
  const credentials: ProviderCredentialRuntime[] = [];
  if (rows.length) {
    secret = undefined;
    for (const row of rows.filter((row) => row.enabled)) {
      const key = decryptSecret(row.keyEnc, row.keyAad, secretKey(r.ownerUserId));
      if (row.keyAad !== credentialAad(row.id)) {
        const keyEnc = encryptSecret(key, credentialAad(row.id), secretKey(r.ownerUserId));
        await getDb().update(schema.providerCredential).set({ keyEnc, keyAad: credentialAad(row.id) }).where(eq(schema.providerCredential.id, row.id));
      }
      if (!credentials.some(c => c.key === key)) credentials.push({ id: row.id, key });
    }
    secret = credentials[0]?.key;
  }
  const options = (r.options as Record<string, string> | null) ?? {};
  const cloud: CloudAuth | undefined = preset?.cloud && {
    kind: preset.cloud.kind,
    service: preset.cloud.service,
    mode: cloudModeOf(preset, options),
    options,
    ...(secret !== undefined && { secret }),
    ownerUserId: r.ownerUserId,
  };
  return {
    id: r.id,
    type: r.type as ProviderType,
    kind: r.kind as ProviderGroup,
    baseUrl: r.baseUrl,
    apiKey: cloud ? undefined : secret,
    ...(rows.length && { credentials }),
    ...(cloud && { cloud, ...(secret !== undefined && { cloudSecret: secret }) }),
    presetId: preset?.id ?? null,
    headers: r.headersEnc ? JSON.parse(decryptSecret(r.headersEnc, `${r.id}:headers`, secretKey(r.ownerUserId))) : {},
    allowPrivateNetwork: r.allowPrivateNetwork,
    enabled: r.enabled,
    ownerUserId: r.ownerUserId,
    options: (r.options as Record<string, string> | null) ?? {},
    billing: billingOf(r),
  };
}
