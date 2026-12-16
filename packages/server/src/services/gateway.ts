/**
 * LLM gateway service (docs/protocol/gateway.md). Transport-agnostic:
 *
 *   const prepared = await prepareMessages(principal, body)    // throws ApiError before streaming
 *   for await (const ev of runMessages(prepared, principal, signal)) send(ev.event, ev.data)
 *
 * Responsibilities: model resolution, capability filtering + negotiation, upstream retries
 * (only before the first content block), fallback chain, usage/cost accounting.
 */
import { setTimeout as sleep } from "node:timers/promises";
import { eq } from "drizzle-orm";
import { ensureDb, getDb, schema } from "../db/index.ts";
import { config } from "../env.ts";
import { anthropicAdapter } from "../gateway/adapters/anthropic.ts";
import { bedrockInvokeAdapter, vertexAnthropicAdapter } from "../gateway/adapters/cloud-anthropic.ts";
import { openaiChatAdapter } from "../gateway/adapters/openai-chat.ts";
import { openaiResponsesAdapter } from "../gateway/adapters/openai-responses.ts";
import type { Adapter, AdapterTarget, UpstreamRequest } from "../gateway/adapters/types.ts";
import { billedPricing, computeCost, emptyUsage, estimateTokens, mergeUsage } from "../gateway/cost.ts";
import { authorize, CloudAuthError, forgetCloudToken } from "../gateway/cloud/credentials.ts";
import { classifyHttpFailure, networkFailure } from "../gateway/errors.ts";
import { computeFeatures, normalizeRequest } from "../gateway/features.ts";
import type { CanonicalRequest, GatewayEvent, StopReason, UpstreamFailure, Usage } from "../gateway/types.ts";
import { ApiError } from "../lib/errors.ts";
import { newId } from "../lib/ids.ts";
import { appendFileSync } from "node:fs";
import { guardedFetch } from "../lib/ssrf.ts";
import { resolveCacheId } from "../limits/cache.ts";
import { acquireCredential } from "./credentialPool.ts";
import { captureRateLimits } from "../limits/headers.ts";
import type { Principal } from "./devices.ts";
import { disableFeature, getDisabledFeatures, resolveModelForUser, type ModelEntry } from "./models.ts";
import { modelTiers, tieredPricing, type BilledTier } from "./model-tiers.ts";
import { billingOf } from "./presets.ts";
import { loadProviderRuntime, redactSecrets, type ProviderType } from "./providers.ts";
import { enforceQuotas } from "./quotas.ts";
import { countMetric, recordMetric } from "../telemetry/metrics.ts";

const ADAPTERS: Record<ProviderType, Adapter> = {
  anthropic: anthropicAdapter,
  "openai-chat": openaiChatAdapter,
  "openai-responses": openaiResponsesAdapter,
  "bedrock-invoke": bedrockInvokeAdapter,
  "vertex-anthropic": vertexAnthropicAdapter,
};

/** Retry-after values above this are surfaced to the client instead of waited out. */
const MAX_RETRY_DELAY_MS = 60_000;
/** On `overloaded`, switch to the next fallback model after this many retries on the current one. */
const RETRIES_BEFORE_FALLBACK = 2;
const MAX_NEGOTIATION_ROUNDS = 5;

export interface PreparedMessages {
  req: CanonicalRequest;
  model: ModelEntry;
}

// Dev aid: HARNESS_DEBUG_UPSTREAM=<file> appends every upstream request (URL and body, never headers, so no
// keys) as one JSON line.
function debugUpstream(url: string, body: unknown) {
  const file = process.env.HARNESS_DEBUG_UPSTREAM;
  if (!file) return;
  try {
    appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), url, body }) + "\n");
  } catch {
    // Debug output only.
  }
}

export async function prepareMessages(principal: Principal, body: unknown): Promise<PreparedMessages> {
  const req = normalizeRequest(body, { requireStream: true });
  const model = await resolveModelForUser(req.model, principal.user);
  // Spend limits are checked before any upstream call (RESOURCE_EXHAUSTED + QUOTA_EXCEEDED).
  await enforceQuotas(principal.user, req.metadata?.session_id || undefined);
  return { req, model };
}

export function backoffDelay(retry: number, base = config().upstreamRetryBaseMs): number {
  const exp = Math.min(base * 2 ** retry, 32_000);
  return Math.round(exp * (1 + Math.random() * 0.25));
}

type AttemptResult =
  | { ok: true; stopReason: StopReason | null }
  | { ok: false; failure: UpstreamFailure; committed: boolean; sent: UpstreamRequest; target: AdapterTarget };

function errorEvent(f: Pick<UpstreamFailure, "type" | "message" | "retryAfterMs" | "status">): GatewayEvent {
  const error: Record<string, unknown> = { type: f.type, message: f.message };
  if (f.retryAfterMs !== undefined) error.retry_after_ms = f.retryAfterMs;
  if (f.status !== undefined) error.upstream_status = f.status;
  return { event: "error", data: { type: "error", error } };
}

async function fallbackChain(primary: ModelEntry, principal: Principal): Promise<ModelEntry[]> {
  const chain = [primary];
  for (const id of primary.fallbacks) {
    try {
      const m = await resolveModelForUser(id, principal.user);
      // A fallback with a smaller context window could not take the same conversation.
      if (m.contextWindow < primary.contextWindow) continue;
      if (!chain.some((c) => c.id === m.id)) chain.push(m);
    } catch {
      // invisible or deleted fallback: skip
    }
  }
  return chain;
}

export async function* runMessages(
  prepared: PreparedMessages,
  principal: Principal,
  signal?: AbortSignal,
): AsyncGenerator<GatewayEvent> {
  const { req } = prepared;
  const cfg = config();
  const startedAt = Date.now();
  const messageId = newId("msg");
  const chain = await fallbackChain(prepared.model, principal);

  let retries = 0;
  let usage: Usage = emptyUsage();
  let committed = false;
  let served: ModelEntry = prepared.model;
  let status: "ok" | "error" | "aborted" = "error";
  let stopReason: StopReason | null = null;
  let errorType: string | undefined;
  let billedTier: BilledTier | undefined;

  /** One upstream attempt; yields client events, returns the outcome. */
  async function* attempt(model: ModelEntry): AsyncGenerator<GatewayEvent, AttemptResult> {
    const provider = await loadProviderRuntime(model.providerId);
    const adapter = ADAPTERS[provider.type];
    const features = computeFeatures(req, model, await getDisabledFeatures(model.id));
    let candidates = provider.credentials;
    let lease: ReturnType<typeof acquireCredential> | undefined;
    let target: AdapterTarget = { model, provider, features };
    let sent = adapter.buildRequest(req, target);
    if (candidates && !candidates.length) {
      return { ok: false, failure: { type: "permission", message: "Provider has no enabled API keys", retryable: false }, committed: false, sent, target };
    }
    let payload = "";
    usage = emptyUsage();
    // The price of the tier that was actually asked for: negotiation may have dropped it.
    billedTier =
      features.speed || features.cacheTtl
        ? {
            multiplier: features.speed && modelTiers({ presetId: provider.presetId ?? null, type: provider.type, upstreamModel: model.upstreamModel, promptCache: model.capabilities.prompt_cache }).speed_multipliers[features.speed],
            cacheTtl: features.cacheTtl,
          }
        : undefined;

    // The client's keepalive pings must not keep a stalled upstream alive: an upstream silent for
    // upstreamIdleTimeoutMs (before the headers or between body chunks) fails the attempt, which is retried
    // like a dropped connection while nothing reached the client.
    const idle = new AbortController();
    const stalled = (): AttemptResult => ({
      ok: false,
      failure: { type: "upstream", message: `Upstream sent nothing for ${Math.round(cfg.upstreamIdleTimeoutMs / 1000)}s`, retryable: true },
      committed,
      sent,
      target,
    });
    let timer: NodeJS.Timeout | undefined;
    const touch = () => {
      clearTimeout(timer);
      if (cfg.upstreamIdleTimeoutMs > 0) timer = setTimeout(() => idle.abort(), cfg.upstreamIdleTimeoutMs);
    };
    touch();
    try {
      let res;
      try {
        for (;;) {
          if (candidates?.length) {
            lease = acquireCredential(candidates);
            const selected = lease.credential;
            candidates = candidates.filter(c => c.id !== selected.id);
            target = { model, provider: { ...provider, apiKey: selected.key }, features };
          }
          sent = adapter.buildRequest(req, target);
          payload = JSON.stringify(sent.body);
          debugUpstream(sent.url, sent.body);
          const headers = provider.cloud ? await authorize(provider.cloud, { method: "POST", url: sent.url, headers: sent.headers, body: payload }) : sent.headers;
          res = await guardedFetch(sent.url, {
            method: "POST",
            headers,
            body: payload,
            signal: signal ? AbortSignal.any([signal, idle.signal]) : idle.signal,
            allowPrivateNetwork: provider.allowPrivateNetwork,
          });
          captureRateLimits(resolveCacheId(provider.id, target.provider.apiKey), res.headers);
          const tryNext = (res.status === 401 || res.status === 402 || res.status === 403 || res.status === 429 || res.status >= 500) && candidates?.length;
          if (tryNext) {
            await res.body?.cancel();
            lease?.release();
            continue;
          }
          break;
        }
      } catch (err) {
        if (signal?.aborted) throw err;
        if (idle.signal.aborted) return stalled();
        if (err instanceof CloudAuthError) {
          return { ok: false, failure: { type: err.retryable ? "upstream" : "permission", message: err.message, retryable: err.retryable }, committed: false, sent, target };
        }
        if (err instanceof ApiError) {
          return { ok: false, failure: { type: "upstream", message: err.message, retryable: false }, committed: false, sent, target };
        }
        return { ok: false, failure: networkFailure(err), committed: false, sent, target };
      }
      if (!res) {
        return { ok: false, failure: networkFailure(new Error("No upstream response")), committed: false, sent, target };
      }
      if (!res.ok || !res.body) {
        // A token the upstream refuses may have been revoked: the next request gets a new one.
        if (provider.cloud && (res.status === 401 || res.status === 403)) forgetCloudToken(provider.cloud);
        const text = await res.text().catch(() => "");
        return { ok: false, failure: classifyHttpFailure(res.status, res.headers, text), committed: false, sent, target };
      }

      const commit = (): GatewayEvent => {
        committed = true;
        served = model;
        return {
          event: "message_start",
          data: {
            type: "message_start",
            message: {
              id: messageId,
              model: req.model,
              role: "assistant",
              content: [],
              stop_reason: null,
              usage: { input_tokens: usage.input_tokens, output_tokens: usage.output_tokens },
            },
          },
        };
      };

      touch();
      const body = (res.body as ReadableStream<Uint8Array>).pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, ctl) {
            touch();
            ctl.enqueue(chunk);
          },
        }),
      );
      try {
        for await (const ev of adapter.translate(body, target)) {
          switch (ev.kind) {
            case "start":
              usage = mergeUsage(usage, ev.usage);
              break;
            case "usage":
              usage = mergeUsage(usage, ev.usage);
              break;
            case "block":
              if (!committed) yield commit();
              yield { event: ev.event, data: ev.data };
              break;
            case "error":
              return { ok: false, failure: ev.error, committed, sent, target };
            case "stop": {
              usage = mergeUsage(usage, ev.usage);
              if (!committed) yield commit();
              const delta: Record<string, unknown> = { stop_reason: ev.stop_reason };
              if (ev.stop_reason === "stop_sequence" && ev.stop_sequence) delta.stop_sequence = ev.stop_sequence;
              yield { event: "message_delta", data: { type: "message_delta", delta, usage: { ...usage } } };
              const harness: Record<string, unknown> = {
                cost_usd: computeCost(usage, tieredPricing(billedPricing(model.pricing, provider.billing), billedTier)),
                upstream_model: model.upstreamModel,
                retries,
                // Catalog alias that answered; differs from req.model after a fallback.
                served_model: model.id,
              };
              yield { event: "message_stop", data: { type: "message_stop", harness } };
              return { ok: true, stopReason: ev.stop_reason };
            }
          }
        }
      } catch (err) {
        if (signal?.aborted || !idle.signal.aborted) throw err;
        return stalled();
      }
      if (idle.signal.aborted) return stalled();
      return {
        ok: false,
        failure: { type: "upstream", message: "Upstream stream ended unexpectedly", retryable: true },
        committed,
        sent,
        target,
      };
    } finally {
      lease?.release();
      clearTimeout(timer);
    }
  }

  try {
    chainLoop: for (let ci = 0; ci < chain.length; ci++) {
      const model = chain[ci]!;
      const hasFallback = ci < chain.length - 1;
      let modelRetries = 0;
      let negotiations = 0;
      for (;;) {
        const result = yield* attempt(model);
        if (result.ok) {
          status = "ok";
          stopReason = result.stopReason;
          return;
        }
        const failure = { ...result.failure, message: redactSecrets(result.failure.message, result.target.provider) };
        errorType = failure.type;
        if (result.committed) {
          // Content already reached the client: no retries, report and close.
          yield errorEvent(failure);
          return;
        }

        const feature = ADAPTERS[result.target.provider.type].rejectedFeature(failure, result.sent, result.target.features);
        if (feature && negotiations < MAX_NEGOTIATION_ROUNDS) {
          negotiations++;
          console.warn(`[harness] model ${model.id}: upstream rejected "${feature}", retrying without it`);
          await disableFeature(model.id, feature, failure.message);
          continue;
        }

        // A used-up usage limit is never retried on the same model; a fallback model, if any, is tried at once.
        const unavailable = failure.type === "overloaded" || failure.type === "quota_exceeded";
        if (unavailable && hasFallback && modelRetries >= RETRIES_BEFORE_FALLBACK && retries < cfg.upstreamMaxRetries) {
          retries++;
          yield retryEvent(retries, cfg.upstreamMaxRetries, 0, failure);
          continue chainLoop;
        }

        const delay = failure.retryAfterMs ?? backoffDelay(modelRetries);
        if (failure.retryable && retries < cfg.upstreamMaxRetries && delay <= MAX_RETRY_DELAY_MS) {
          retries++;
          modelRetries++;
          yield retryEvent(retries, cfg.upstreamMaxRetries, delay, failure);
          await sleep(delay, undefined, { signal });
          continue;
        }

        if (unavailable && hasFallback && retries < cfg.upstreamMaxRetries) {
          retries++;
          yield retryEvent(retries, cfg.upstreamMaxRetries, 0, failure);
          continue chainLoop;
        }

        yield errorEvent(failure);
        return;
      }
    }
  } catch (err) {
    if (signal?.aborted) {
      status = "aborted";
      return;
    }
    console.error("[harness] gateway error", err);
    errorType = "internal";
    yield errorEvent({ type: "internal", message: "Internal gateway error" });
  } finally {
    await recordUsage({
      principal,
      req,
      model: served,
      usage,
      retries,
      status,
      stopReason,
      errorType: status === "ok" ? undefined : errorType,
      durationMs: Date.now() - startedAt,
      tier: billedTier,
    }).catch((e) => console.error("[harness] failed to record usage", e));
  }
}

function retryEvent(retry: number, max: number, delayMs: number, failure: UpstreamFailure): GatewayEvent {
  // `attempt` is the number of the retry about to be made (1..max), so it never passes `max_retries`.
  return {
    event: "harness_retry",
    data: {
      attempt: retry,
      max_retries: max,
      retry_delay_ms: delayMs,
      error: { type: failure.type, message: failure.message, ...(failure.status ? { upstream_status: failure.status } : {}) },
    },
  };
}

async function recordUsage(r: {
  principal: Principal;
  req: CanonicalRequest;
  model: ModelEntry;
  usage: Usage;
  retries: number;
  status: string;
  stopReason: StopReason | null;
  errorType?: string;
  durationMs: number;
  tier?: BilledTier;
}) {
  await ensureDb();
  // A subscription / coding plan provider's requests count tokens only (services/presets.ts billing).
  const provider = await getDb().query.provider.findFirst({ where: eq(schema.provider.id, r.model.providerId) });
  const pricing = tieredPricing(billedPricing(r.model.pricing, provider ? billingOf(provider) : "metered"), r.tier);
  await getDb()
    .insert(schema.usageRecord)
    .values({
      id: newId("usg"),
      userId: r.principal.user.id,
      deviceId: r.principal.deviceId ?? null,
      modelId: r.model.id,
      providerId: r.model.providerId,
      upstreamModel: r.model.upstreamModel,
      requestClass: r.req.metadata?.request_class ?? null,
      sessionId: r.req.metadata?.session_id ?? null,
      agentId: r.req.metadata?.agent_id ?? null,
      inputTokens: r.usage.input_tokens,
      outputTokens: r.usage.output_tokens,
      cacheReadTokens: r.usage.cache_read_input_tokens,
      cacheWriteTokens: r.usage.cache_creation_input_tokens,
      costUsd: computeCost(r.usage, pricing),
      priced: pricing !== null,
      retries: r.retries,
      status: r.status,
      stopReason: r.stopReason,
      errorType: r.errorType ?? null,
      durationMs: r.durationMs,
      createdAt: new Date(),
    });
  // Personal providers are their owner's business: counted, not named.
  const attrs = { model: provider?.ownerUserId ? "personal" : r.model.id, provider: provider?.ownerUserId ? "personal" : r.model.providerId, status: r.status };
  countMetric("harness.llm.requests", 1, attrs);
  countMetric("harness.llm.tokens", r.usage.input_tokens, { ...attrs, kind: "input" });
  countMetric("harness.llm.tokens", r.usage.output_tokens, { ...attrs, kind: "output" });
  countMetric("harness.llm.tokens", r.usage.cache_read_input_tokens, { ...attrs, kind: "cache_read" });
  countMetric("harness.llm.tokens", r.usage.cache_creation_input_tokens, { ...attrs, kind: "cache_write" });
  if (!provider?.ownerUserId) countMetric("harness.llm.cost", computeCost(r.usage, pricing), attrs, "USD");
  recordMetric("harness.llm.duration", r.durationMs, attrs, "ms");
}

// --- count_tokens --------------------------------------------------------------------

export async function countTokens(principal: Principal, body: unknown): Promise<{ input_tokens: number; estimated: boolean }> {
  const req = normalizeRequest(body, { requireStream: false });
  const model = await resolveModelForUser(req.model, principal.user);
  const provider = await loadProviderRuntime(model.providerId);
  const adapter = ADAPTERS[provider.type];
  const target: AdapterTarget = { model, provider, features: computeFeatures(req, model, await getDisabledFeatures(model.id)) };
  if (adapter.buildCountTokens) {
    const up = adapter.buildCountTokens(req, target);
    try {
      const countBody = JSON.stringify(up.body);
      const res = await guardedFetch(up.url, {
        method: "POST",
        headers: provider.cloud ? await authorize(provider.cloud, { method: "POST", url: up.url, headers: up.headers, body: countBody }) : up.headers,
        body: countBody,
        allowPrivateNetwork: provider.allowPrivateNetwork,
        signal: AbortSignal.timeout(30_000),
      });
      if (res.ok) {
        const j = (await res.json()) as { input_tokens?: number };
        if (typeof j.input_tokens === "number") return { input_tokens: j.input_tokens, estimated: false };
      } else {
        await res.body?.cancel();
      }
    } catch {
      // fall through to estimate
    }
  }
  return { input_tokens: estimateTokens({ s: req.system, m: req.messages, t: req.tools }), estimated: true };
}
