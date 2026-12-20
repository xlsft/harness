/**
 * Connect implementation of harness.llm.v1.ProviderService: proto <-> src/services/providers.ts, models.ts,
 * discovery.ts and src/decision/classifier.ts. Global providers and the server-default classifier need the
 * admin role; personal providers and the caller's own classifier override belong to the caller
 * (services/providers.ts has the scope rules).
 */
import { serverPolicyFor } from "../services/managed-policy.ts";
import type { ConnectRouter, HandlerContext } from "@connectrpc/connect";
import { ClassifierChoice, ProviderScope, ProviderService, type Classifier, type ClassifierOverride as ClassifierOverrideMsg } from "../gen/harness/llm/v1/providers_pb.ts";
import {
  decisionModelsFor,
  setDecisionModels,
  getClassifier,
  getClassifierOverride,
  setClassifier,
  setClassifierOverride,
  testClassifierProvider,
  type ClassifierOverride,
  type ClassifierSettings,
} from "../decision/classifier.ts";
import { can, need } from "../auth/roles.ts";
import { ApiError } from "../lib/errors.ts";
import type { PublicUser } from "../services/devices.ts";
import { discoverModelsForUser, invalidateProviderDiscovery, listedCapabilitiesOf, listedLimitsOf, listedPriceOf, testLlmProvider } from "../services/discovery.ts";
import { refreshModelPrices } from "../services/price-refresh.ts";
import { catalogStatus } from "../services/price-catalog.ts";
import {
  ROLE_SLOT_NAMES,
  acceptHeldPrice,
  addProviderModel,
  getSlots,
  listModelsForUser,
  listProviderModels,
  removeProviderModel,
  priceSetByHand,
  setProviderModelEfforts,
  setProviderModelPricing,
  setSlots,
  type ModelEntry,
  type ModelPricing,
  type Slots,
  forgetModelNegotiations,
} from "../services/models.ts";
import { BUILTIN_SEARCH_ID, PRESETS, PROTOCOLS } from "../services/presets.ts";
import { getSearchSettings, setMySearch, setSearchDefault, testSearchProvider, type SearchSettings } from "../search/resolve.ts";
import {
  PROVIDER_TYPES,
  addProviderCredential,
  createProvider,
  deleteProvider,
  deleteProviderCredential,
  getProvider,
  listProviderCredentials,
  listProvidersForUser,
  providerForUser,
  providerConnectionChanged,
  updateProvider,
  updateProviderCredential,
  type ProviderInput,
  type PublicProvider,
} from "../services/providers.ts";
import { checkClientVersion, requirePrincipal } from "./context.ts";
import { effortName, effortToProto } from "./convert.ts";
import { guard } from "./errors.ts";

function pricingToProto(p: ModelPricing) {
  return { input: p.input, output: p.output, cacheRead: p.cache_read ?? 0, cacheWrite: p.cache_write ?? 0 };
}

async function priceCatalogToProto() {
  const { enabled, updated_at } = await catalogStatus();
  return { enabled, updatedAt: updated_at };
}

function modelToProto(m: ModelEntry) {
  const held = m.priceChangeHeld;
  return {
    id: m.id,
    displayName: m.displayName,
    upstreamModel: m.upstreamModel,
    contextWindow: BigInt(m.contextWindow),
    maxOutputTokens: BigInt(m.maxOutputTokens),
    enabled: m.enabled,
    efforts: m.capabilities.effort.map(effortToProto),
    defaultEffort: effortToProto(m.capabilities.default_effort ?? ""),
    pricing: m.pricing ? pricingToProto(m.pricing) : undefined,
    pricingSetByHand: priceSetByHand({ set_by_hand: m.setByHand }),
    pricingSource: m.pricingSource ?? "",
    pricingUpdatedAt: m.pricingUpdatedAt?.toISOString() ?? "",
    priceChangeHeld: held ? { proposed: pricingToProto(held.proposed), source: held.source, heldAt: held.held_at } : undefined,
  };
}

async function providerToProto(p: PublicProvider, user: PublicUser) {
  const editable = p.scope === "personal" || can(user, "providers.write");
  const typed = p.group === "classifier" && p.type === "decision-model";
  const defaults = typed ? PRESETS.find(item => item.id === p.preset_id)?.default_models ?? [] : [];
  const models = typed
    ? (await decisionModelsFor(p, defaults.map(item => item.upstream_model))).map(id => ({
        id, upstreamModel: id, displayName: defaults.find(item => item.upstream_model === id)?.display_name ?? id, enabled: true,
      }))
    : (await listProviderModels(p.id, user)).map(modelToProto);
  const credentials = await listProviderCredentials(p.id);
  const active = credentials.find((c) => c.status === "active") ?? credentials[0];
  return {
    id: p.id,
    scope: p.scope === "personal" ? ProviderScope.PERSONAL : ProviderScope.GLOBAL,
    type: p.type,
    displayName: p.display_name ?? "",
    baseUrl: p.base_url,
    apiKeySet: credentials.length ? credentials.some((c) => c.enabled) : p.api_key_set,
    apiKeyHint: active?.hint ?? p.api_key_hint ?? "",
    credentials: credentials.map((c) => ({ id: c.id, label: c.label, hint: c.hint, enabled: c.enabled, priority: c.priority, status: c.status })),
    headerNames: p.header_names,
    enabled: p.enabled,
    allowPrivateNetwork: p.allow_private_network,
    editable,
    models,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
    presetId: p.preset_id ?? "",
    group: p.group,
    // A cloud provider's options name its account (access key id, tenant): those who cannot change it have no use for them.
    options: !typed && (p.group === "search" || editable) ? p.options : {},
    billing: p.group === "llm" ? p.billing : "",
  };
}

function searchSettingsToProto(s: SearchSettings) {
  return {
    settings: {
      defaultProviderId: s.default_provider_id,
      myProviderId: s.my_provider_id,
      effectiveProviderId: s.effective_provider_id,
      editable: s.editable,
    },
  };
}

/** The scope an update or delete works in, after checking the caller may change the provider. */
async function writableOwner(id: string, user: PublicUser) {
  const { owner, writable } = await providerForUser(id, user);
  if (!writable) throw new ApiError("permission", "Only admins can change global providers");
  return owner;
}

function requireAdmin(user: PublicUser) {
  need(user, "providers.write");
}

function classifierToProto(c: ClassifierSettings): Classifier {
  return {
    $typeName: "harness.llm.v1.Classifier",
    enabled: c.enabled,
    providerId: c.provider_id,
    endpoint: c.endpoint,
    model: c.model,
    minProbability: c.min_probability,
    minMargin: c.min_margin,
    onUncertain: c.on_uncertain,
    timeoutMs: c.timeout_ms,
    llmModel: c.llm_model,
  };
}

const CHOICE_TO_PROTO: Record<ClassifierOverride["choice"], ClassifierChoice> = {
  default: ClassifierChoice.UNSPECIFIED,
  none: ClassifierChoice.NONE,
  provider: ClassifierChoice.PROVIDER,
};

/** The caller's override and the server default it applies over (Get/SetMyClassifier). */
async function myClassifierToProto(user: PublicUser) {
  const [mine, def] = await Promise.all([getClassifierOverride(user), getClassifier()]);
  return {
    mine: { choice: CHOICE_TO_PROTO[mine.choice], providerId: mine.provider_id, llmModel: mine.llm_model },
    defaultProviderId: def.enabled ? def.provider_id : "",
    defaultLlmModel: def.llm_model,
  };
}

function overrideFromProto(m: ClassifierOverrideMsg | undefined): Partial<ClassifierOverride> {
  if (!m) return {};
  const choice = m.choice === ClassifierChoice.NONE ? "none" : m.choice === ClassifierChoice.PROVIDER ? "provider" : m.choice === ClassifierChoice.UNSPECIFIED ? "default" : undefined;
  if (!choice) throw new ApiError("invalid_request", "Unknown classifier choice");
  return { choice, provider_id: m.providerId, llm_model: m.llmModel };
}

/** The role slots as configured ("" for one that follows its default); the classifier slot is not shown. */
function slotsToProto(s: Slots) {
  return { main: s.main ?? "", small: s.small ?? "", plan: s.plan ?? "", title: s.title ?? "", subagent: s.subagent ?? "" };
}

export function registerProviderService(router: ConnectRouter): void {
  const principal = async (ctx: HandlerContext) => {
    checkClientVersion(ctx);
    return (await requirePrincipal(ctx)).user;
  };

  router.service(ProviderService, {
    listPresets: guard(async (_req, ctx: HandlerContext) => {
      await principal(ctx);
      return {
        presets: PRESETS.map((p) => ({
          id: p.id,
          group: p.group,
          displayName: p.display_name,
          description: p.description,
          type: p.type,
          baseUrl: p.base_url,
          fields: p.fields.map((f) => ({ name: f.name, label: f.label, required: f.required, placeholder: f.placeholder ?? "", modes: f.modes ?? [], multiline: !!f.multiline })),
          docsUrl: p.docs_url ?? "",
          keyUrl: p.key_url ?? "",
          defaultModels: p.default_models.map((m) => ({
            upstreamModel: m.upstream_model,
            displayName: m.display_name,
            contextWindow: BigInt(m.context_window ?? 0),
            maxOutputTokens: BigInt(m.max_output_tokens ?? 0),
          })),
          icon: p.icon,
          discoversModels: p.discovers_models,
          local: !!p.local,
          options: (p.options ?? []).map((o) => ({
            name: o.name,
            label: o.label,
            kind: o.kind,
            choices: (o.choices ?? []).map((c) => ({ value: c.value, label: c.label, globalOnly: !!c.global_only })),
            defaultValue: o.default_value ?? "",
            placeholder: o.placeholder ?? "",
            min: o.min ?? 0,
            max: o.max ?? 0,
            modes: o.modes ?? [],
            required: !!o.required,
          })),
          builtin: !!p.builtin,
          billing: p.group === "llm" ? (p.billing ?? "metered") : "",
          cloud: p.cloud?.kind ?? "",
        })),
        protocols: PROTOCOLS.map((p) => ({ id: p.id, group: p.group, label: p.label, baseUrlHint: p.base_url_hint })),
      };
    }),

    listProviders: guard(async (_req, ctx: HandlerContext) => {
      const user = await principal(ctx);
      const providers = await listProvidersForUser(user);
      return {
        providers: await Promise.all(providers.map((p) => providerToProto(p, user))),
        types: [...PROVIDER_TYPES],
        canManageGlobal: can(user, "providers.write"),
        priceCatalog: await priceCatalogToProto(),
      };
    }),

    createProvider: guard(async (req, ctx: HandlerContext) => {
      const user = await principal(ctx);
      const global = req.scope === ProviderScope.GLOBAL;
      if (global) requireAdmin(user);
      else if (req.scope !== ProviderScope.PERSONAL) throw new ApiError("invalid_request", "scope must be GLOBAL or PERSONAL");
      const input: ProviderInput = {
        preset_id: req.presetId || undefined,
        kind: req.group || undefined,
        type: req.type,
        display_name: req.displayName || null,
        base_url: req.baseUrl,
        api_key: req.apiKey || null,
        headers: req.headers,
        allow_private_network: req.allowPrivateNetwork,
        options: req.options,
      };
      if (global) input.id = req.id;
      else if (req.id) throw new ApiError("invalid_request", "Personal providers get a generated id");
      if (!global && (await serverPolicyFor(user)).personalProvidersDisabled) throw new ApiError("permission", "Your organization does not allow personal providers");
      const p = await createProvider(input, global ? null : { userId: user.id });
      return { provider: await providerToProto(p, user) };
    }),

    updateProvider: guard(async (req, ctx: HandlerContext) => {
      const user = await principal(ctx);
      const owner = await writableOwner(req.id, user);
      const input: ProviderInput = {};
      if (req.type !== undefined) input.type = req.type;
      if (req.displayName !== undefined) input.display_name = req.displayName;
      if (req.baseUrl !== undefined) input.base_url = req.baseUrl;
      if (req.apiKey !== undefined) input.api_key = req.apiKey || null;
      if (req.headers !== undefined) input.headers = req.headers.values;
      if (req.enabled !== undefined) input.enabled = req.enabled;
      if (req.allowPrivateNetwork !== undefined) input.allow_private_network = req.allowPrivateNetwork;
      if (req.options !== undefined) input.options = req.options.values;
      if (req.decisionModels) {
        requireAdmin(user);
        if (Object.keys(input).length) throw new ApiError("invalid_request", "Update decision models separately from the connection");
        await setDecisionModels(req.id, req.decisionModels.ids, user.id);
        return { provider: await providerToProto(await getProvider(req.id, owner), user) };
      }
      const p = await updateProvider(req.id, input, owner);
      if (providerConnectionChanged(input)) await invalidateProviderDiscovery(req.id);
      return { provider: await providerToProto(p, user) };
    }),

    deleteProvider: guard(async (req, ctx: HandlerContext) => {
      const user = await principal(ctx);
      await deleteProvider(req.id, await writableOwner(req.id, user), req);
      if (req.resolution.case) forgetModelNegotiations(req.confirmedModelIds);
      await invalidateProviderDiscovery(req.id);
      return {};
    }),

    addProviderCredential: guard(async (req, ctx: HandlerContext) => {
      const user = await principal(ctx);
      const owner = await writableOwner(req.providerId, user);
      await addProviderCredential(req.providerId, { api_key: req.apiKey, label: req.label }, owner);
      await invalidateProviderDiscovery(req.providerId);
      return { provider: await providerToProto(await getProvider(req.providerId, owner), user) };
    }),

    updateProviderCredential: guard(async (req, ctx: HandlerContext) => {
      const user = await principal(ctx);
      const owner = await writableOwner(req.providerId, user);
      await updateProviderCredential(req.providerId, req.credentialId, { api_key: req.apiKey, label: req.label, enabled: req.enabled, priority: req.priority }, owner);
      await invalidateProviderDiscovery(req.providerId);
      return { provider: await providerToProto(await getProvider(req.providerId, owner), user) };
    }),

    deleteProviderCredential: guard(async (req, ctx: HandlerContext) => {
      const user = await principal(ctx);
      const owner = await writableOwner(req.providerId, user);
      await deleteProviderCredential(req.providerId, req.credentialId, owner);
      await invalidateProviderDiscovery(req.providerId);
      return { provider: await providerToProto(await getProvider(req.providerId, owner), user) };
    }),

    discoverModels: guard(async (req, ctx: HandlerContext) => {
      const user = await principal(ctx);
      const r = await discoverModelsForUser(req.providerId, user);
      return {
        models: r.models.map((m) => ({
          upstreamModel: m.upstream_model,
          displayName: m.display_name,
          contextWindow: BigInt(m.context_window ?? 0),
          maxOutputTokens: BigInt(m.max_output_tokens ?? 0),
          modelIds: m.catalog_ids,
        })),
      };
    }),

    addModel: guard(async (req, ctx: HandlerContext) => {
      const user = await principal(ctx);
      const m = await addProviderModel(
        req.providerId,
        {
          id: req.id,
          upstream_model: req.upstreamModel,
          display_name: req.displayName,
          // What the screen leaves out comes from the provider's model list, then the defaults.
          context_window: Number(req.contextWindow) || listedLimitsOf(req.providerId, req.upstreamModel)?.context_window || 0,
          max_output_tokens: Number(req.maxOutputTokens) || listedLimitsOf(req.providerId, req.upstreamModel)?.max_output_tokens || 0,
          // False says nothing here (the field is not optional, and the settings screens leave it out).
          capabilities: { ...(req.thinking && { thinking: true }), ...(req.images && { images: true }) },
          listed: listedCapabilitiesOf(req.providerId, req.upstreamModel),
          pricing: listedPriceOf(req.providerId, req.upstreamModel),
        },
        user,
      );
      return { model: modelToProto(m) };
    }),

    testProvider: guard(async (req, ctx: HandlerContext) => {
      checkClientVersion(ctx);
      const p = await requirePrincipal(ctx);
      // The built-in search has no row; running a sample query on it is harmless, so anyone may.
      if (req.providerId === BUILTIN_SEARCH_ID) {
        const r = await testSearchProvider(BUILTIN_SEARCH_ID);
        return { ok: r.ok, message: r.message, modelCount: 0 };
      }
      const { row, writable } = await providerForUser(req.providerId, p.user);
      if (!writable) throw new ApiError("permission", "Only admins can change global providers");
      if (row.kind === "image") throw new ApiError("invalid_request", "Image providers do not support chat tests");
      const r =
        row.kind === "classifier" ? await testClassifierProvider(row.id, p) : row.kind === "search" ? await testSearchProvider(row.id) : await testLlmProvider(row.id);
      return { ok: r.ok, message: r.message, modelCount: r.model_count };
    }),

    setModelEfforts: guard(async (req, ctx: HandlerContext) => {
      const user = await principal(ctx);
      const defaultEffort = req.defaultEffort === undefined ? undefined : effortName(req.defaultEffort);
      return { model: modelToProto(await setProviderModelEfforts(req.modelId, req.efforts.map(effortName), user, defaultEffort)) };
    }),

    setModelPricing: guard(async (req, ctx: HandlerContext) => {
      const user = await principal(ctx);
      const p = req.pricing;
      // A zero cache price on the wire means "same as input", which is what leaving it out says here.
      const pricing = p ? { input: p.input, output: p.output, ...(p.cacheRead && { cache_read: p.cacheRead }), ...(p.cacheWrite && { cache_write: p.cacheWrite }) } : null;
      return { model: modelToProto(await setProviderModelPricing(req.modelId, pricing, user)) };
    }),

    acceptModelPriceChange: guard(async (req, ctx: HandlerContext) => {
      const user = await principal(ctx);
      return { model: modelToProto(await acceptHeldPrice(req.modelId, user)) };
    }),

    refreshModelPrices: guard(async (_req, ctx: HandlerContext) => {
      requireAdmin(await principal(ctx));
      const r = await refreshModelPrices();
      return { ok: r.ok, message: r.message, updated: r.updated, held: r.held, priceCatalog: await priceCatalogToProto() };
    }),

    removeModel: guard(async (req, ctx: HandlerContext) => {
      const user = await principal(ctx);
      await removeProviderModel(req.modelId, user);
      return {};
    }),

    getClassifier: guard(async (_req, ctx: HandlerContext) => {
      requireAdmin(await principal(ctx));
      return { classifier: classifierToProto(await getClassifier()) };
    }),

    setClassifier: guard(async (req, ctx: HandlerContext) => {
      const user = await principal(ctx);
      requireAdmin(user);
      const c = req.classifier;
      if (!c) throw new ApiError("invalid_request", "classifier is required");
      if (c.onUncertain && c.onUncertain !== "next" && c.onUncertain !== "ask") throw new ApiError("invalid_request", 'on_uncertain must be "next" or "ask"');
      const out = await setClassifier(
        {
          enabled: c.enabled,
          provider_id: c.providerId,
          endpoint: c.endpoint,
          model: c.model,
          min_probability: c.minProbability,
          min_margin: c.minMargin,
          on_uncertain: (c.onUncertain || "next") as "next" | "ask",
          timeout_ms: c.timeoutMs,
          llm_model: c.llmModel,
        },
        user.id,
      );
      return { classifier: classifierToProto(out) };
    }),

    getMyClassifier: guard(async (_req, ctx: HandlerContext) => {
      return myClassifierToProto(await principal(ctx));
    }),

    setMyClassifier: guard(async (req, ctx: HandlerContext) => {
      const user = await principal(ctx);
      await setClassifierOverride(user, overrideFromProto(req.mine));
      return myClassifierToProto(user);
    }),

    getSearch: guard(async (_req, ctx: HandlerContext) => {
      return searchSettingsToProto(await getSearchSettings(await principal(ctx)));
    }),

    setSearchDefault: guard(async (req, ctx: HandlerContext) => {
      return searchSettingsToProto(await setSearchDefault(await principal(ctx), req.providerId));
    }),

    setMySearch: guard(async (req, ctx: HandlerContext) => {
      return searchSettingsToProto(await setMySearch(await principal(ctx), req.providerId));
    }),

    getSlots: guard(async (_req, ctx: HandlerContext) => {
      const user = await principal(ctx);
      // An empty slot resolves to the first catalog model, an empty title slot to the small slot.
      const catalog = await listModelsForUser(user);
      const first = String(catalog.models[0]?.id ?? "");
      const small = catalog.slots.small ? String(catalog.slots.small) : first;
      const defaults: Slots = { main: first, small: first, plan: first, title: small };
      return { slots: slotsToProto(await getSlots()), editable: can(user, "providers.write"), defaults: slotsToProto(defaults) };
    }),

    setSlots: guard(async (req, ctx: HandlerContext) => {
      requireAdmin(await principal(ctx));
      const input = req.slots;
      if (!input) throw new ApiError("invalid_request", "slots is required");
      // The classifier slot belongs to SetClassifier and the image slot to ImageService.SetImageDefault; keep them.
      const cur = await getSlots();
      const next: Slots = { classifier: cur.classifier, image: cur.image };
      for (const name of ROLE_SLOT_NAMES) next[name] = input[name];
      return { slots: slotsToProto(await setSlots(next)) };
    }),
  });
}

