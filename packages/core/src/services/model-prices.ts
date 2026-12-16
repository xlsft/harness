/**
 * What a model costs, and keeping that current. Order of authority: by hand, then the provider's own model list, then the
 * catalog (services/price-catalog.ts), then the preset. A source updates a price of its own or of a lower rank, never one
 * of a higher rank; the source goes with the price on the model row. A list or catalog change past MAX_CHANGE either way,
 * or to zero, is not applied by itself: the old price stays and the change is held on the model until someone accepts it
 * (models.ts acceptHeldPrice) or a later value makes it moot. A model without a price takes any value.
 *
 * Prices apply to requests from then on: a usage record holds the cost computed when it was written (services/gateway.ts
 * recordUsage). Plan providers stay unpriced. Nothing here runs per request or per user.
 */
import { eq } from "drizzle-orm";
import { ensureDb, getDb, schema } from "../db/index.ts";
import { priceSetByHand, type HeldPriceChange, type ModelPricing, type PriceSource } from "./models.ts";
import { catalogPriceOf, loadCatalogSnapshot } from "./price-catalog.ts";
import { billingOf, presetOf, presetPriceOf } from "./presets.ts";

const MAX_CHANGE = 5;

const RANK: Record<PriceSource, number> = { preset: 1, catalog: 2, list: 3, hand: 4 };

export interface PriceChangeCount {
  /** Models whose price or its source changed. */
  updated: number;
  /** Models with a change newly held back. */
  held: number;
}

/** Whether two prices say the same, whatever the order of their keys or a cache price of 0 against none. */
export function samePrice(a: ModelPricing | null | undefined, b: ModelPricing | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  const same = (x: Partial<ModelPricing> | undefined, y: Partial<ModelPricing> | undefined) =>
    x?.input === y?.input && x?.output === y?.output && (x?.cache_read || 0) === (y?.cache_read || 0) && (x?.cache_write || 0) === (y?.cache_write || 0);
  return same(a, b) && same(a.long_context, b.long_context) && a.long_context?.above_tokens === b.long_context?.above_tokens;
}

const tooFar = (from: number | undefined, to: number | undefined) => {
  if (from === undefined || to === undefined || from === to) return false;
  if (from === 0 || to === 0) return true;
  return Math.max(from / to, to / from) > MAX_CHANGE;
};

/**
 * Whether a change needs someone to look at it. Input and output decide, also of the long-context tier when both have one;
 * a cache price only when both state it, since one that appears only says what used to follow input.
 */
export function changeIsHeld(from: ModelPricing, to: ModelPricing): boolean {
  const parts = (x: Partial<ModelPricing>, y: Partial<ModelPricing>) =>
    tooFar(x.input, y.input) || tooFar(x.output, y.output) || tooFar(x.cache_read, y.cache_read) || tooFar(x.cache_write, y.cache_write);
  return parts(from, to) || (!!from.long_context && !!to.long_context && parts(from.long_context, to.long_context));
}

export interface PriceState {
  pricing: ModelPricing | null;
  source: PriceSource | null;
  held: HeldPriceChange | null;
}

export interface PriceOffers {
  list?: ModelPricing;
  catalog?: ModelPricing;
  preset?: ModelPricing;
}

/**
 * The state of a model after what its sources say now; `current` itself when nothing changes. By hand is the caller's to
 * check. A price with no recorded source (from before sources were) reads as the preset's when it is the preset's number.
 * Otherwise nobody can tell who set it, so it ranks as a list price: its own list may update it, a catalog does not.
 */
export function decidePrice(current: PriceState, offers: PriceOffers, now: Date): PriceState {
  const offer: { source: Exclude<PriceSource, "hand">; pricing: ModelPricing } | undefined = offers.list
    ? { source: "list", pricing: offers.list }
    : offers.catalog
      ? { source: "catalog", pricing: offers.catalog }
      : offers.preset && { source: "preset", pricing: offers.preset };
  if (!offer) return current;
  const had = current.pricing;
  const source: PriceSource = current.source ?? (!had || samePrice(had, offers.preset) ? "preset" : "list");
  if (had && RANK[offer.source] < RANK[source]) return current;
  if (had && samePrice(had, offer.pricing)) {
    return current.source === offer.source && !current.held ? current : { pricing: had, source: offer.source, held: null };
  }
  // A preset is checked by hand and ships with the server: no guard.
  if (had && offer.source !== "preset" && changeIsHeld(had, offer.pricing)) {
    if (current.held?.source === offer.source && samePrice(current.held.proposed, offer.pricing)) return current;
    return { ...current, held: { proposed: offer.pricing, source: offer.source, held_at: now.toISOString() } };
  }
  return { pricing: offer.pricing, source: offer.source, held: null };
}

/**
 * Brings models in line with their sources (one provider, or all of them), with what is known here and asking nobody:
 * the stored catalog snapshot, the preset, and `listed`, a list the caller just read for that one provider.
 */
export async function applyModelPrices(opts: { providerId?: string; listed?: ReadonlyMap<string, ModelPricing> } = {}): Promise<PriceChangeCount> {
  await ensureDb();
  const snapshot = await loadCatalogSnapshot();
  const rows = await getDb()
    .select()
    .from(schema.model)
    .innerJoin(schema.provider, eq(schema.provider.id, schema.model.providerId))
    .where(opts.providerId ? eq(schema.model.providerId, opts.providerId) : undefined);
  const count: PriceChangeCount = { updated: 0, held: 0 };
  const now = new Date();
  for (const { model, provider } of rows) {
    // Image models are priced per image (src/images/pricing.ts), which no token catalog says.
    if (model.kind === "image" || priceSetByHand(model.capabilities) || billingOf(provider) === "plan") continue;
    const current: PriceState = {
      pricing: (model.pricing as ModelPricing | null) ?? null,
      source: model.pricingSource as PriceSource | null,
      held: (model.priceChangeHeld as HeldPriceChange | null) ?? null,
    };
    const next = decidePrice(
      current,
      {
        list: opts.listed?.get(model.upstreamModel),
        catalog: catalogPriceOf(snapshot, provider, model.upstreamModel),
        preset: presetPriceOf(provider, model.upstreamModel),
      },
      now,
    );
    if (next === current) continue;
    const moved = next.pricing !== current.pricing || next.source !== current.source;
    if (moved) count.updated++;
    if (next.held && next.held !== current.held) {
      count.held++;
      console.warn(`[harness] model price change held for ${model.id}: ${JSON.stringify(current.pricing)} -> ${JSON.stringify(next.held.proposed)} (${next.held.source})`);
    }
    await getDb()
      .update(schema.model)
      .set({ pricing: next.pricing, pricingSource: next.source, priceChangeHeld: next.held, ...(moved && { pricingUpdatedAt: now }) })
      .where(eq(schema.model.id, model.id));
  }
  return count;
}
