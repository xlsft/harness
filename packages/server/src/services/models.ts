/**
 * Model catalog, default slots and capability-negotiation memory.
 *
 * A model belongs to the scope of its provider (services/providers.ts):
 *   - global models (global provider): admin-chosen aliases, offered to every user the model's `roles` allow;
 *   - personal models (personal provider): offered only to the provider's owner. Their id is always
 *     `<provider id>/<upstream model>`; personal provider ids are random and carry a reserved prefix, so a
 *     personal id can neither clash with a global alias nor with another user's model.
 * A user's catalog is the global models first, then their own; slots point at global models only (a user
 * without any global model gets their first own model as the default).
 */
import { and, asc, eq, isNull, or } from "drizzle-orm";
import { serverPolicyFor, providerAllowed } from "./managed-policy.ts";
import { ensureDb, getDb, schema } from "../db/index.ts";
import { EFFORT_LEVELS, type Effort } from "../gateway/effort.ts";
import { ApiError } from "../lib/errors.ts";
import type { PublicUser } from "./devices.ts";
import { modelTiers, type CacheTtl, type SpeedTier } from "./model-tiers.ts";
import { catalogPriceOf, loadCatalogSnapshot } from "./price-catalog.ts";
import { billingOf, presetOf, presetPriceOf } from "./presets.ts";
import { PERSONAL_PREFIX, providerForUser } from "./providers.ts";

export interface ModelCapabilities {
  thinking: boolean;
  effort: Effort[];
  images: boolean;
  pdf: boolean;
  parallel_tool_calls: boolean;
  prompt_cache: boolean;
  /** The level recommended for a new session, one of `effort`. Absent: none; stored as "" when set to none by hand. */
  default_effort?: Effort | "";
}

/** What a provider's model list can say about a model. */
const LISTED_CAPS = ["thinking", "effort", "images", "pdf", "default_effort"] as const;
export type ListedCapabilities = Partial<Pick<ModelCapabilities, (typeof LISTED_CAPS)[number]>>;

/** The capabilities whose value by hand wins over a default: what a list says, and the prompt cache (see toEntry). */
const HAND_SET_CAPS = [...LISTED_CAPS, "prompt_cache"] as const;

/** As stored: `set_by_hand` names capabilities someone set, and the token limits given explicitly, so a list leaves them alone even when empty. */
type StoredCapabilities = Partial<ModelCapabilities> & { set_by_hand?: string[] };
type EntryCapabilities = ModelCapabilities & { set_by_hand?: string[] };
type LimitSetByHand = "context_window" | "max_output_tokens";
export const limitSetByHand = (capabilities: unknown): LimitSetByHand[] => {
  const set = (capabilities as StoredCapabilities | null)?.set_by_hand;
  return set?.filter((key): key is LimitSetByHand => key === "context_window" || key === "max_output_tokens") ?? [];
};

/** USD per 1M tokens. */
export interface ModelPricing {
  input: number;
  output: number;
  cache_read?: number;
  cache_write?: number;
  /** The prices of a request whose prompt is longer than `above_tokens`, for vendors that charge by prompt length. */
  long_context?: { above_tokens: number; input: number; output: number; cache_read?: number; cache_write?: number };
}

/** Where a model's price came from, highest authority last: see services/model-prices.ts. */
export type PriceSource = "preset" | "catalog" | "list" | "hand";

/** A price change too large to apply by itself (services/model-prices.ts). */
export interface HeldPriceChange {
  proposed: ModelPricing;
  source: "catalog" | "list";
  held_at: string;
}

const PRICE_SET_BY_HAND = "pricing";
const CONTEXT_SET_BY_HAND = "context_window";
const OUTPUT_SET_BY_HAND = "max_output_tokens";

/** "chat": GatewayService.StreamMessage; "image": GatewayService.GenerateImages (src/images, docs/design/images.md). */
export type ModelKind = "chat" | "image";

export interface ModelEntry {
  id: string;
  kind: ModelKind;
  displayName: string;
  providerId: string;
  upstreamModel: string;
  contextWindow: number;
  maxOutputTokens: number;
  capabilities: EntryCapabilities;
  /** The capabilities someone set by hand. */
  setByHand?: string[];
  pricing: ModelPricing | null;
  /** Null: not known, a price from before sources were recorded. */
  pricingSource: PriceSource | null;
  pricingUpdatedAt: Date | null;
  priceChangeHeld: HeldPriceChange | null;
  /** For showing (shownAs): the provider's name and the model's id as a person reads it. */
  providerName?: string;
  displayId?: string;
  fallbacks: string[];
  extraBody: Record<string, unknown> | null;
  roles: string[] | null;
  enabled: boolean;
  /** Owner of the model's provider; null for a global model. */
  ownerUserId: string | null;
  /** From the provider and model (services/model-tiers.ts), where the entry is listed or used. */
  speedTiers?: SpeedTier[];
  cacheTtls?: CacheTtl[];
}

/**
 * `title`: model of session titles; falls back to `small`. `classifier`: model of the auto-mode decision
 * classifier (src/decision/llm.ts); falls back to `small`.
 */
/** The output limit of a model whose provider did not say one, nor the person who added it. */
export const DEFAULT_MAX_OUTPUT_TOKENS = 8192;

export const SLOT_NAMES = ["main", "small", "plan", "title", "subagent", "classifier", "image"] as const;
/** The slots the settings screens set (ProviderService.SetSlots); the classifier has its own call. */
export const ROLE_SLOT_NAMES = ["main", "small", "plan", "title", "subagent"] as const;
export type Slots = Partial<Record<(typeof SLOT_NAMES)[number], string>>;

const DEFAULT_CAPS: ModelCapabilities = {
  thinking: false,
  effort: [],
  images: false,
  pdf: false,
  parallel_tool_calls: true,
  prompt_cache: false,
};

type Row = typeof schema.model.$inferSelect;

/** What the UI shows for a model's provider and id: a personal provider's generated `u-...` id means nothing to anyone. */
function shownAs(r: Row, provider: typeof schema.provider.$inferSelect) {
  const preset = presetOf(provider);
  const providerName = provider.displayName || preset?.display_name || provider.id;
  return { providerName, displayId: provider.ownerUserId ? r.upstreamModel : r.id };
}

/** The speed tiers and cache lifetimes the entry's provider has for it. */
function withTiers(m: ModelEntry, provider: typeof schema.provider.$inferSelect): ModelEntry {
  const tiers = modelTiers({ presetId: presetOf(provider)?.id ?? null, type: provider.type, upstreamModel: m.upstreamModel, promptCache: m.capabilities.prompt_cache });
  return { ...m, speedTiers: tiers.speed_tiers, cacheTtls: tiers.cache_ttls };
}

/** Provider types that speak Anthropic's Messages API, where every model takes `cache_control`. */
const ANTHROPIC_TYPES = new Set(["anthropic", "bedrock-invoke", "vertex-anthropic"]);

function toEntry(r: Row, provider: { ownerUserId: string | null; type: string }): ModelEntry {
  const { set_by_hand, ...capabilities } = (r.capabilities ?? {}) as StoredCapabilities;
  if (!capabilities.default_effort) delete capabilities.default_effort;
  // No model list says so, and a model added without it would send no cache breakpoints: on unless set by hand. An
  // endpoint that refuses it gets it switched off by capability negotiation.
  if (ANTHROPIC_TYPES.has(provider.type) && !set_by_hand?.includes("prompt_cache")) capabilities.prompt_cache = true;
  const limitsSetByHand = limitSetByHand(r.capabilities);
  return {
    ownerUserId: provider.ownerUserId,
    id: r.id,
    kind: r.kind === "image" ? "image" : "chat",
    displayName: r.displayName,
    providerId: r.providerId,
    upstreamModel: r.upstreamModel,
    contextWindow: r.contextWindow,
    maxOutputTokens: r.maxOutputTokens,
    capabilities: { ...DEFAULT_CAPS, ...capabilities, ...(limitsSetByHand.length && { set_by_hand: limitsSetByHand }) },
    setByHand: set_by_hand,
    pricing: (r.pricing as ModelPricing | null) ?? null,
    pricingSource: set_by_hand?.includes(PRICE_SET_BY_HAND) ? "hand" : (r.pricingSource as PriceSource | null),
    pricingUpdatedAt: r.pricingUpdatedAt,
    priceChangeHeld: (r.priceChangeHeld as HeldPriceChange | null) ?? null,
    fallbacks: (r.fallbacks as string[]) ?? [],
    extraBody: (r.extraBody as Record<string, unknown> | null) ?? null,
    roles: (r.roles as string[] | null) ?? null,
    enabled: r.enabled,
  };
}

/** Shape of GET /api/llm/models entries (docs/protocol/gateway.md). */
export function catalogEntry(m: ModelEntry) {
  const { set_by_hand, ...capabilities } = m.capabilities;
  const out: Record<string, unknown> = {
    id: m.id,
    display_name: m.displayName,
    provider: m.providerId,
    provider_name: m.providerName || m.providerId,
    display_id: m.displayId || m.id,
    context_window: m.contextWindow,
    max_output_tokens: m.maxOutputTokens,
    capabilities: { ...capabilities, speed_tiers: m.speedTiers ?? [], cache_ttls: m.cacheTtls ?? [] },
  };
  if (m.pricing) out.pricing = m.pricing;
  return out;
}

/** Admin view: catalog entry plus server-only fields. */
export function adminEntry(m: ModelEntry) {
  return {
    ...catalogEntry(m),
    provider_id: m.providerId,
    upstream_model: m.upstreamModel,
    fallbacks: m.fallbacks,
    extra_body: m.extraBody,
    roles: m.roles,
    enabled: m.enabled,
    kind: m.kind,
  };
}

/** Personal models: only their owner. Global models: the model's roles. */
function canSee(m: ModelEntry, user: PublicUser): boolean {
  if (!m.enabled) return false;
  if (m.ownerUserId) return m.ownerUserId === user.id;
  return !m.roles || m.roles.includes(user.role);
}

// --- Client-facing ---------------------------------------------------------------

export async function listModelsForUser(user: PublicUser) {
  await ensureDb();
  const rows = await getDb()
    .select()
    .from(schema.model)
    .innerJoin(schema.provider, eq(schema.provider.id, schema.model.providerId))
    .where(and(eq(schema.provider.enabled, true), or(isNull(schema.provider.ownerUserId), eq(schema.provider.ownerUserId, user.id))))
    .orderBy(asc(schema.model.sortOrder), asc(schema.model.createdAt));
  const policy = await serverPolicyFor(user);
  const entries = rows
    .filter((r) => providerAllowed(policy, r.provider))
    .map((r) => ({ ...withTiers(toEntry(r.model, r.provider), r.provider), ...shownAs(r.model, r.provider) }))
    .filter((m) => canSee(m, user));
  const ordered = [...entries.filter((m) => !m.ownerUserId), ...entries.filter((m) => m.ownerUserId)];
  const visible = ordered.filter((m) => m.kind === "chat");
  const images = ordered.filter((m) => m.kind === "image");
  const ids = new Set(visible.map((m) => m.id));
  const slots = await getSlots();
  const effective: Slots = {};
  // The image slot never falls back: a session without an image model has no ImageGeneration tool.
  if (slots.image && images.some((m) => m.id === slots.image)) effective.image = slots.image;
  for (const name of SLOT_NAMES) {
    if (name === "image") continue;
    const v = slots[name];
    if (v && ids.has(v)) effective[name] = v;
    else if (name === "title" && effective.small) effective.title = effective.small;
    else if (name !== "subagent" && visible[0]) effective[name] = visible[0].id;
  }
  return { models: visible.map(catalogEntry), image_models: images.map(catalogEntry), slots: effective };
}

/**
 * Resolves a model alias for a request, enforcing visibility (another user's model is "not available") and the kind of
 * request: a chat request never reaches an image model, nor an image request a chat model.
 */
export async function resolveModelForUser(id: string, user: PublicUser, kind: ModelKind = "chat"): Promise<ModelEntry> {
  const m = await findModel(id);
  if (!m || !canSee(m, user)) throw new ApiError("not_found", `Model ${id} is not available`);
  if (m.kind !== kind) {
    throw new ApiError("invalid_request", kind === "image" ? `Model ${id} is not an image model` : `Model ${id} is an image model; it only takes image generation requests`);
  }
  const policy = await serverPolicyFor(user);
  if (policy.allowedProviders || policy.personalProvidersDisabled) {
    const provider = await getDb().query.provider.findFirst({ where: eq(schema.provider.id, m.providerId) });
    if (!provider || !providerAllowed(policy, provider)) throw new ApiError("permission", `Your organization does not allow model ${id}`);
  }
  return m;
}

/** Any model, global or personal (no visibility check). */
export async function findModel(id: string): Promise<ModelEntry | undefined> {
  await ensureDb();
  const [r] = await getDb()
    .select()
    .from(schema.model)
    .innerJoin(schema.provider, eq(schema.provider.id, schema.model.providerId))
    .where(eq(schema.model.id, id))
    .limit(1);
  return r ? withTiers(toEntry(r.model, r.provider), r.provider) : undefined;
}

/** A global model; personal models are invisible to server-wide settings (slots, classifier). */
export async function findGlobalModel(id: string): Promise<ModelEntry | undefined> {
  const m = await findModel(id);
  return m && !m.ownerUserId ? m : undefined;
}

// --- Admin CRUD --------------------------------------------------------------------

export interface ModelInput {
  id?: string;
  display_name?: string;
  provider_id?: string;
  upstream_model?: string;
  context_window?: number;
  max_output_tokens?: number;
  capabilities?: Partial<ModelCapabilities>;
  pricing?: ModelPricing | null;
  fallbacks?: string[];
  extra_body?: Record<string, unknown> | null;
  roles?: string[] | null;
  enabled?: boolean;
  sort_order?: number;
}

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;

function validateCaps(c: unknown): Partial<ModelCapabilities> {
  if (c === undefined) return {};
  if (typeof c !== "object" || c === null) throw new ApiError("invalid_request", "capabilities must be an object");
  const caps = c as Record<string, unknown>;
  const out: Partial<ModelCapabilities> = {};
  for (const k of ["thinking", "images", "pdf", "parallel_tool_calls", "prompt_cache"] as const) {
    if (caps[k] !== undefined) {
      if (typeof caps[k] !== "boolean") throw new ApiError("invalid_request", `capabilities.${k} must be boolean`);
      out[k] = caps[k] as boolean;
    }
  }
  if (caps.effort !== undefined) {
    if (!Array.isArray(caps.effort) || caps.effort.some((e) => !EFFORT_LEVELS.includes(e))) {
      throw new ApiError("invalid_request", `capabilities.effort must be a subset of ${EFFORT_LEVELS.join(", ")}`);
    }
    out.effort = EFFORT_LEVELS.filter((l) => (caps.effort as string[]).includes(l));
  }
  if (caps.default_effort !== undefined) {
    const d = caps.default_effort ?? "";
    if (d !== "" && !EFFORT_LEVELS.includes(d as Effort)) {
      throw new ApiError("invalid_request", `capabilities.default_effort must be one of ${EFFORT_LEVELS.join(", ")}, or empty for none`);
    }
    out.default_effort = d as Effort | "";
  }
  return out;
}

/** `caps` as it stands after `given`: a recommended level is one the model takes. One named by hand must be; one that stopped being goes. */
function settledDefaultEffort(caps: Partial<ModelCapabilities>, given: Partial<ModelCapabilities>): Partial<ModelCapabilities> {
  const d = caps.default_effort;
  if (!d || caps.effort?.includes(d)) return caps;
  if (given.default_effort) throw new ApiError("invalid_request", `capabilities.default_effort must be one of the model's effort levels, not ${d}`);
  return { ...caps, default_effort: "" };
}

/** `caps` with the capabilities given by hand on top of the ones already recorded as such. */
function markSetByHand(caps: Partial<ModelCapabilities>, given: Partial<ModelCapabilities>, before: string[] = []): StoredCapabilities {
  const set = [...new Set([...before, ...HAND_SET_CAPS.filter((k) => given[k] !== undefined)])];
  return set.length ? { ...caps, set_by_hand: set } : caps;
}

function withLimitsSetByHand(caps: StoredCapabilities, input: ModelInput): StoredCapabilities {
  const set = [
    ...caps.set_by_hand ?? [],
    ...(input.context_window !== undefined ? [CONTEXT_SET_BY_HAND] : []),
    ...(input.max_output_tokens !== undefined ? [OUTPUT_SET_BY_HAND] : []),
  ];
  return { ...caps, ...(set.length && { set_by_hand: set }) };
}

/**
 * Merge missing metadata and synchronize explicit provider effort lists.
 * @param stored Persisted capabilities including manual overrides.
 * @param listed Effective catalog metadata.
 * @param syncEffort Whether the upstream explicitly listed the levels on this discovery.
 * @returns Updated capabilities or undefined when nothing changed.
 */
export function backfilledCapabilities(stored: unknown, listed: ListedCapabilities | undefined, syncEffort = false): StoredCapabilities | undefined {
  if (!listed) return undefined;
  const caps = (stored ?? {}) as StoredCapabilities;
  const added: ListedCapabilities = {};
  if (listed.thinking && !caps.thinking && !caps.set_by_hand?.includes("thinking")) added.thinking = true;
  if (listed.effort && (syncEffort || !caps.effort?.length) && !caps.set_by_hand?.includes("effort") && listed.effort.join() !== caps.effort?.join()) {
    added.effort = listed.effort;
  }
  const levels = added.effort ?? caps.effort;
  const recommended = listed.default_effort && levels?.includes(listed.default_effort) ? listed.default_effort : "";
  if (!caps.set_by_hand?.includes("default_effort") && (syncEffort || !caps.default_effort) && recommended !== (caps.default_effort ?? "")) {
    added.default_effort = recommended;
  }
  if (caps.default_effort && added.effort && !added.effort.includes(caps.default_effort)) added.default_effort = recommended;
  if (listed.images && !caps.images && !caps.set_by_hand?.includes("images")) added.images = true;
  if (listed.pdf && !caps.pdf && !caps.set_by_hand?.includes("pdf")) added.pdf = true;
  return Object.keys(added).length ? { ...caps, ...added } : undefined;
}

function validatePrices(o: Record<string, unknown>, at: string) {
  for (const k of ["input", "output", "cache_read", "cache_write"]) {
    if (o[k] !== undefined && (typeof o[k] !== "number" || !Number.isFinite(o[k]) || (o[k] as number) < 0)) {
      throw new ApiError("invalid_request", `${at}.${k} must be a non-negative number`);
    }
  }
  if (typeof o.input !== "number" || typeof o.output !== "number") {
    throw new ApiError("invalid_request", `${at}.input and ${at}.output are required`);
  }
}

function validatePricing(p: unknown): ModelPricing | null {
  if (p === null || p === undefined) return null;
  const o = p as Record<string, unknown>;
  validatePrices(o, "pricing");
  if (o.long_context !== undefined) {
    const l = o.long_context as Record<string, unknown>;
    if (typeof l !== "object" || l === null || typeof l.above_tokens !== "number" || !(l.above_tokens > 0)) {
      throw new ApiError("invalid_request", "pricing.long_context.above_tokens must be a positive number");
    }
    validatePrices(l, "pricing.long_context");
  }
  return o as unknown as ModelPricing;
}

/** Whether someone set a model's price by hand, also to none: nothing fills it in then. */
export function priceSetByHand(storedCapabilities: unknown): boolean {
  return !!(storedCapabilities as StoredCapabilities | null)?.set_by_hand?.includes(PRICE_SET_BY_HAND);
}

function withPriceSetByHand(caps: StoredCapabilities): StoredCapabilities {
  return { ...caps, set_by_hand: [...new Set([...(caps.set_by_hand ?? []), PRICE_SET_BY_HAND])] };
}

function positiveInt(v: unknown, name: string): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v <= 0) throw new ApiError("invalid_request", `${name} must be a positive integer`);
  return v;
}

/** The admin API manages global models only: the provider must be a global one. */
async function assertGlobalProvider(id: string) {
  const p = await getDb().query.provider.findFirst({ where: and(eq(schema.provider.id, id), isNull(schema.provider.ownerUserId)) });
  if (!p) throw new ApiError("invalid_request", `Unknown provider ${id}`);
}

async function globalModel(id: string): Promise<ModelEntry> {
  const m = await findGlobalModel(id);
  if (!m) throw new ApiError("not_found", `Model ${id} not found`);
  return m;
}

/** Global models (admin API). */
export async function listModelsAdmin() {
  await ensureDb();
  const rows = await getDb()
    .select()
    .from(schema.model)
    .innerJoin(schema.provider, eq(schema.provider.id, schema.model.providerId))
    .where(isNull(schema.provider.ownerUserId))
    .orderBy(asc(schema.model.sortOrder), asc(schema.model.createdAt));
  return rows.map((r) => adminEntry(toEntry(r.model, r.provider)));
}

export async function getModelAdmin(id: string) {
  return adminEntry(await globalModel(id));
}

export async function createModel(input: ModelInput) {
  await ensureDb();
  if (!input.id || !ID_RE.test(input.id)) throw new ApiError("invalid_request", "id is required ([A-Za-z0-9._:/-])");
  if (input.id.startsWith(PERSONAL_PREFIX)) throw new ApiError("invalid_request", `Model ids starting with "${PERSONAL_PREFIX}" are reserved for personal models`);
  if (!input.provider_id) throw new ApiError("invalid_request", "provider_id is required");
  if (!input.upstream_model) throw new ApiError("invalid_request", "upstream_model is required");
  await assertGlobalProvider(input.provider_id);
  // A price the admin gives is theirs: nothing updates it, as with updateModel.
  await insertModel({ ...(input as ModelInput & { id: string; provider_id: string; upstream_model: string }), price_source: "hand" });
  return getModelAdmin(input.id);
}

export async function insertModel(input: ModelInput & { id: string; provider_id: string; upstream_model: string; listed?: ListedCapabilities; price_source: "list" | "hand" }) {
  if (await findModel(input.id)) throw new ApiError("invalid_request", `Model ${input.id} already exists`, { status: 409 });
  const provider = await getDb().query.provider.findFirst({ where: eq(schema.provider.id, input.provider_id) });
  if (provider?.kind === "image") throw new ApiError("invalid_request", "Image providers only serve image models");
  if (provider?.kind === "classifier") throw new ApiError("invalid_request", "Classifier providers serve no chat models");
  if (provider?.kind === "search") throw new ApiError("invalid_request", "Search providers serve no chat models");
  if (provider?.kind === "speech") throw new ApiError("invalid_request", `Unknown provider ${input.provider_id}`);
  const now = new Date();
  // A price given goes first, then the highest source that knows one (services/model-prices.ts).
  const given = validatePricing(input.pricing);
  const catalog = provider && catalogPriceOf(await loadCatalogSnapshot(), provider, input.upstream_model);
  const preset = provider && presetPriceOf(provider, input.upstream_model);
  const pricing = given ?? catalog ?? preset ?? null;
  const pricingSource: PriceSource | null = given ? input.price_source : catalog ? "catalog" : preset ? "preset" : null;
  const caps = validateCaps(input.capabilities);
  const capabilities = markSetByHand(settledDefaultEffort({ ...DEFAULT_CAPS, ...input.listed, ...caps }, caps), caps);
  const stored = withLimitsSetByHand(capabilities, input);
  await getDb()
    .insert(schema.model)
    .values({
      id: input.id,
      displayName: input.display_name ?? input.id,
      providerId: input.provider_id,
      upstreamModel: input.upstream_model,
      kind: "chat",
      contextWindow: positiveInt(input.context_window ?? 128_000, "context_window"),
      maxOutputTokens: positiveInt(input.max_output_tokens ?? DEFAULT_MAX_OUTPUT_TOKENS, "max_output_tokens"),
      capabilities: pricingSource === "hand" ? withPriceSetByHand(stored) : stored,
      pricing,
      pricingSource,
      pricingUpdatedAt: pricing ? now : null,
      fallbacks: validateFallbacks(input.fallbacks, input.id),
      extraBody: input.extra_body ?? null,
      roles: input.roles ?? null,
      enabled: input.enabled ?? true,
      sortOrder: input.sort_order ?? 0,
      createdAt: now,
      updatedAt: now,
    });
}

function validateFallbacks(f: unknown, self: string): string[] {
  if (f === undefined || f === null) return [];
  if (!Array.isArray(f) || f.some((x) => typeof x !== "string" || x === self)) {
    throw new ApiError("invalid_request", "fallbacks must be an array of other model ids");
  }
  return f as string[];
}

export async function updateModel(id: string, input: ModelInput) {
  const cur = await globalModel(id);
  const patch: Partial<Row> = { updatedAt: new Date() };
  if (input.display_name !== undefined) patch.displayName = input.display_name;
  if (input.provider_id !== undefined) {
    await assertGlobalProvider(input.provider_id);
    patch.providerId = input.provider_id;
  }
  if (input.upstream_model !== undefined) patch.upstreamModel = input.upstream_model;
  // A change held for what the model was before says nothing about what it is now.
  if (input.upstream_model !== undefined || input.provider_id !== undefined) patch.priceChangeHeld = null;
  if (input.context_window !== undefined) patch.contextWindow = positiveInt(input.context_window, "context_window");
  if (input.max_output_tokens !== undefined) patch.maxOutputTokens = positiveInt(input.max_output_tokens, "max_output_tokens");
  if (input.capabilities !== undefined) {
    const given = validateCaps(input.capabilities);
    patch.capabilities = markSetByHand(settledDefaultEffort({ ...cur.capabilities, ...given }, given), given, cur.setByHand);
  }
  if (input.pricing !== undefined) {
    patch.pricing = validatePricing(input.pricing);
    patch.capabilities = withPriceSetByHand((patch.capabilities ?? { ...cur.capabilities, set_by_hand: cur.setByHand }) as StoredCapabilities);
    Object.assign(patch, { pricingSource: "hand", pricingUpdatedAt: new Date(), priceChangeHeld: null });
  }
  if (input.fallbacks !== undefined) patch.fallbacks = validateFallbacks(input.fallbacks, id);
  if (input.extra_body !== undefined) patch.extraBody = input.extra_body;
  if (input.roles !== undefined) patch.roles = input.roles;
  if (input.enabled !== undefined) patch.enabled = input.enabled;
  if (input.sort_order !== undefined) patch.sortOrder = input.sort_order;
  if (input.context_window !== undefined || input.max_output_tokens !== undefined) {
    patch.capabilities = withLimitsSetByHand((patch.capabilities ?? cur.capabilities) as StoredCapabilities, input);
  }
  await getDb().update(schema.model).set(patch).where(eq(schema.model.id, id));
  // Admin changed the model: forget negotiated feature removals so they are re-probed.
  if (input.upstream_model !== undefined || input.provider_id !== undefined) await clearNegotiation(id);
  return getModelAdmin(id);
}

export async function deleteModel(id: string) {
  await globalModel(id);
  await getDb().delete(schema.model).where(eq(schema.model.id, id));
  negotiationCache.delete(id);
  return { deleted: true };
}

// --- Per-user model management (settings UIs, rpc/providers.ts) ----------------------

export interface ProviderModelInput {
  /** Global providers only: the catalog alias (defaults to the upstream model id). */
  id?: string;
  upstream_model?: string;
  display_name?: string;
  context_window?: number;
  max_output_tokens?: number;
  capabilities?: Partial<ModelCapabilities>;
  /** What the provider's model list says it can do; `capabilities` goes over it. */
  listed?: ListedCapabilities;
  /** What the provider's model list says it costs. */
  pricing?: ModelPricing;
}

/**
 * Models of a provider as the user sees them in settings: all of them for whoever may change the provider
 * (admins on global providers, the owner on personal ones), otherwise the ones the user can use.
 */
export async function listProviderModels(providerId: string, user: PublicUser): Promise<ModelEntry[]> {
  const { row, writable } = await providerForUser(providerId, user);
  const rows = await getDb()
    .select()
    .from(schema.model)
    .where(eq(schema.model.providerId, providerId))
    .orderBy(asc(schema.model.sortOrder), asc(schema.model.createdAt));
  // Image models have their own settings (Settings > Images, src/images/service.ts).
  const all = rows.map((r) => toEntry(r, row)).filter((m) => m.kind === "chat");
  return writable ? all : all.filter((m) => canSee(m, user));
}

/**
 * Adds a model to a provider the user may change. On a personal provider the id is always
 * `<provider id>/<upstream model>`; on a global one (admins) it is the given alias or the upstream id.
 */
export async function addProviderModel(providerId: string, input: ProviderModelInput, user: PublicUser): Promise<ModelEntry> {
  const { row, writable } = await providerForUser(providerId, user);
  if (!writable) throw new ApiError("permission", "Only admins can change global providers");
  const upstream = input.upstream_model?.trim();
  if (!upstream) throw new ApiError("invalid_request", "upstream_model is required");
  if (upstream.length > 200) throw new ApiError("invalid_request", "upstream_model is too long");
  let id: string;
  if (row.ownerUserId) {
    id = `${providerId}/${upstream}`;
  } else {
    id = input.id?.trim() || upstream;
    if (id.startsWith(PERSONAL_PREFIX)) throw new ApiError("invalid_request", `Model ids starting with "${PERSONAL_PREFIX}" are reserved for personal models`);
  }
  if (!ID_RE.test(id)) throw new ApiError("invalid_request", `Model id ${id} may only use letters, digits and . _ : / -`);
  await insertModel({
    id,
    provider_id: providerId,
    upstream_model: upstream,
    display_name: input.display_name?.trim() || upstream,
    context_window: input.context_window || undefined,
    max_output_tokens: input.max_output_tokens || undefined,
    capabilities: input.capabilities,
    listed: input.listed,
    pricing: input.pricing,
    price_source: "list",
  });
  return (await findModel(id))!;
}

/** A model of a provider the user may change (a global one only as admin). */
async function writableModel(modelId: string, user: PublicUser): Promise<ModelEntry> {
  const m = await findModel(modelId);
  if (!m || m.kind !== "chat") throw new ApiError("not_found", `Model ${modelId} not found`);
  // Throws not_found for another user's provider.
  const { writable } = await providerForUser(m.providerId, user).catch(() => {
    throw new ApiError("not_found", `Model ${modelId} not found`);
  });
  if (!writable) throw new ApiError("permission", "Only admins can change global providers");
  return m;
}

/**
 * Sets a model's effort levels by hand. Kept from then on, also none; a refusal remembered from the upstream goes,
 * so the levels are tried again. `defaultEffort`, when given, sets the recommended level the same way ("": none); alone,
 * over the levels the model already has, it says nothing about them, which stay as they came.
 */
export async function setProviderModelEfforts(modelId: string, efforts: string[], user: PublicUser, defaultEffort?: string): Promise<ModelEntry> {
  const m = await writableModel(modelId, user);
  const { effort } = validateCaps({ effort: efforts });
  const levelsGiven = defaultEffort === undefined || effort!.join() !== m.capabilities.effort.join();
  const given = { ...(levelsGiven && { effort }), ...validateCaps({ default_effort: defaultEffort }) };
  const capabilities = markSetByHand(settledDefaultEffort({ ...m.capabilities, ...given }, given), given, m.setByHand);
  await getDb().update(schema.model).set({ capabilities, updatedAt: new Date() }).where(eq(schema.model.id, modelId));
  if (levelsGiven) await clearNegotiation(modelId, "effort");
  return (await findModel(modelId))!;
}

/**
 * Sets a model's price by hand (null: no price). Kept from then on, nothing goes over it (services/model-prices.ts), and
 * a change held back is moot. A plan provider's requests carry no cost (gateway/cost.ts billedPricing), so there it is refused.
 */
export async function setProviderModelPricing(modelId: string, pricing: ModelPricing | null, user: PublicUser): Promise<ModelEntry> {
  const m = await writableModel(modelId, user);
  const { row } = await providerForUser(m.providerId, user);
  if (billingOf(row) === "plan") throw new ApiError("invalid_request", "A subscription plan's requests carry no price");
  const capabilities = withPriceSetByHand({ ...m.capabilities, set_by_hand: m.setByHand });
  const now = new Date();
  await getDb()
    .update(schema.model)
    .set({ pricing: validatePricing(pricing), pricingSource: "hand", pricingUpdatedAt: now, priceChangeHeld: null, capabilities, updatedAt: now })
    .where(eq(schema.model.id, modelId));
  return (await findModel(modelId))!;
}

/** Takes the price change held back on a model. Not by hand: the model goes on following that source. */
export async function acceptHeldPrice(modelId: string, user: PublicUser): Promise<ModelEntry> {
  const m = await writableModel(modelId, user);
  const held = m.priceChangeHeld;
  if (!held) throw new ApiError("invalid_request", `No price change is held for ${modelId}`);
  const now = new Date();
  await getDb()
    .update(schema.model)
    .set({ pricing: held.proposed, pricingSource: held.source, pricingUpdatedAt: now, priceChangeHeld: null, updatedAt: now })
    .where(eq(schema.model.id, modelId));
  return (await findModel(modelId))!;
}

/** Removes a model from a provider the user may change (a global one only as admin). */
export async function removeProviderModel(modelId: string, user: PublicUser) {
  await writableModel(modelId, user);
  await getDb().delete(schema.model).where(eq(schema.model.id, modelId));
  negotiationCache.delete(modelId);
  return { deleted: true };
}

// --- Slots -------------------------------------------------------------------------

export async function getSlots(): Promise<Slots> {
  await ensureDb();
  const r = await getDb().query.setting.findFirst({ where: eq(schema.setting.key, "slots") });
  return (r?.value as Slots | undefined) ?? {};
}

export async function setSlots(input: Slots) {
  await ensureDb();
  const slots: Slots = {};
  for (const name of SLOT_NAMES) {
    const v = input[name];
    // Unset or empty: the slot follows its default.
    if (v === undefined || v === null || v === "") continue;
    const m = await findGlobalModel(v);
    if (!m) throw new ApiError("invalid_request", `Unknown model ${v} for slot ${name}`);
    if ((name === "image") !== (m.kind === "image")) {
      throw new ApiError("invalid_request", name === "image" ? `Model ${v} is not an image model` : `Model ${v} is an image model, not one for slot ${name}`);
    }
    slots[name] = v;
  }
  await getDb()
    .insert(schema.setting)
    .values({ key: "slots", value: slots, updatedAt: new Date() })
    .onConflictDoUpdate({ target: schema.setting.key, set: { value: slots, updatedAt: new Date() } });
  return slots;
}

// --- Capability negotiation memory ---------------------------------------------------

const negotiationCache = new Map<string, Set<string>>();

/** @param ids Model IDs removed or moved in a committed provider transaction. */
export function forgetModelNegotiations(ids: string[]) {
  for (const id of ids) negotiationCache.delete(id);
}

export async function getDisabledFeatures(modelId: string): Promise<Set<string>> {
  const hit = negotiationCache.get(modelId);
  if (hit) return hit;
  await ensureDb();
  const rows = await getDb().select().from(schema.modelNegotiation).where(eq(schema.modelNegotiation.modelId, modelId));
  const set = new Set(rows.map((r) => r.feature));
  negotiationCache.set(modelId, set);
  return set;
}

export async function disableFeature(modelId: string, feature: string, reason: string): Promise<void> {
  const set = await getDisabledFeatures(modelId);
  if (set.has(feature)) return;
  set.add(feature);
  await getDb()
    .insert(schema.modelNegotiation)
    .values({ modelId, feature, reason: reason.slice(0, 500), createdAt: new Date() })
    .onConflictDoNothing();
}

export async function clearNegotiation(modelId: string, feature?: string): Promise<void> {
  await ensureDb();
  const cond = feature
    ? and(eq(schema.modelNegotiation.modelId, modelId), eq(schema.modelNegotiation.feature, feature))
    : eq(schema.modelNegotiation.modelId, modelId);
  await getDb().delete(schema.modelNegotiation).where(cond);
  negotiationCache.delete(modelId);
}

export async function listNegotiation(modelId: string) {
  await ensureDb();
  const rows = await getDb().select().from(schema.modelNegotiation).where(eq(schema.modelNegotiation.modelId, modelId));
  return rows.map((r) => ({ feature: r.feature, reason: r.reason, created_at: r.createdAt.toISOString() }));
}
