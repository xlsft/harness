import { guardedFetch } from "../lib/ssrf.ts";

const ORIGIN = "https://openrouter.ai/api/v1";
const CATALOG = "/models?output_modalities=image";
const CACHE_MS = 60 * 60_000;
const RETRY_MS = 60_000;
const cache = new Map<string, { expires: number; result: Promise<unknown> }>();

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

function rows(value: unknown) {
  return Array.isArray(value) ? value.map(record) : [];
}

function read(path: string): Promise<unknown> {
  const cached = cache.get(path);
  if (cached && cached.expires > Date.now()) return cached.result;
  for (const [key, entry] of cache) if (entry.expires <= Date.now()) cache.delete(key);
  const result = guardedFetch(ORIGIN + path, {
    method: "GET", allowPrivateNetwork: false, signal: AbortSignal.timeout(6000),
  }).then(async response => {
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(String(response.status));
    }
    return response.json();
  }).catch(() => {
    // Public pricing is optional. Keep settings usable while the catalog is down.
    const entry = cache.get(path);
    if (entry) entry.expires = Date.now() + RETRY_MS;
    return undefined;
  });
  cache.set(path, { result, expires: Date.now() + CACHE_MS });
  return result;
}

function amount(value: unknown) {
  const n = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** Resolve published USD rates for one exact model, keeping variants and endpoint alternatives separate. */
export function resolveRates(pricing: unknown, endpoints: unknown) {
  const rates: { billable: string; unit: string; costUsd: number; variant: string; provider: string }[] = [];
  const sources = rows(endpoints);
  for (const source of sources) {
    const provider = sources.length > 1 && typeof source.provider_name === "string" ? source.provider_name : "";
    for (const line of rows(source.pricing)) {
      const costUsd = amount(line.cost_usd);
      if (costUsd === undefined || typeof line.unit !== "string" || typeof line.billable !== "string") continue;
      const variant = typeof line.variant === "string" ? line.variant : "";
      rates.push({ billable: line.billable, unit: line.unit, costUsd, variant, provider });
    }
  }
  const price = record(pricing);
  // The general catalog normalizes even fixed image fees to tokens. Prefer native units.
  for (const [billable, value] of [
    ["output_image", price.image_output ?? price.image_token],
    ["input_text", price.prompt],
    ["output_text", price.completion],
  ] as const) {
    const costUsd = amount(value);
    if (!costUsd || rates.some(r => r.billable === billable)) continue;
    rates.push({ billable, unit: "token", costUsd, variant: "", provider: "" });
  }
  return rates.length ? { rates } : undefined;
}

/** Resolve display prices without sending credentials or private model IDs to a public catalog. */
export async function loadImageRates(id: string) {
  const catalog = record(await read(CATALOG));
  const model = rows(catalog.data).find(item => item.id === id);
  if (!model) return;
  const native = Array.isArray(model.endpoints) && model.endpoints.includes("/api/v1/images");
  const detail = native && /^[\w.-]+\/[\w.:-]+$/.test(id) ? await read(`/images/models/${id}/endpoints`) : undefined;
  return resolveRates(model.pricing, record(detail).endpoints);
}
