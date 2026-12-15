import { and, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "../db/index.ts";
import { config } from "../env.ts";
import { applyModelMetadata, discoverModels, listsItsPrices } from "./discovery.ts";
import { applyModelPrices, type PriceChangeCount } from "./model-prices.ts";
import { fetchCatalogSnapshot, loadCatalogSnapshot } from "./price-catalog.ts";
import { presetOf } from "./presets.ts";

const DAY_MS = 86_400_000;
/** How often a stale snapshot is looked for: fetched once a day, sooner again only after a failure. */
const CHECK_MS = 3_600_000;

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Asks the global providers that have a priced model list for it (discovery applies what it says). Personal providers
 * wait for their owner to open their list: a background job or an admin's click has no business using someone's key.
 */
async function refreshProviderLists(): Promise<PriceChangeCount> {
  const rows = await getDb()
    .select()
    .from(schema.model)
    .innerJoin(schema.provider, eq(schema.provider.id, schema.model.providerId))
    .where(and(isNull(schema.provider.ownerUserId), eq(schema.provider.enabled, true)));
  const ids = new Set<string>();
  for (const { model, provider } of rows) {
    if (model.pricingSource === "list" || listsItsPrices(presetOf(provider)?.id)) ids.add(provider.id);
  }
  const count: PriceChangeCount = { updated: 0, held: 0 };
  for (const id of ids) {
    try {
      const { prices } = await discoverModels(id);
      count.updated += prices.updated;
      count.held += prices.held;
    } catch (err) {
      console.error(`[harness] could not refresh the model list of ${id}: ${errorText(err)}`);
    }
  }
  return count;
}

/** Combined outcome of the catalog and priced provider lists. */
export interface PriceRefresh extends PriceChangeCount {
  ok: boolean;
  message: string;
}

let listsRefreshedAt = 0;
let running: Promise<PriceRefresh> | undefined;

async function refresh(): Promise<PriceRefresh> {
  let message: string;
  let ok = false;
  if (!config().modelPricesEnabled) {
    message = "The price catalog is off on this server";
  } else {
    try {
      const snapshot = await fetchCatalogSnapshot();
      await applyModelMetadata({ snapshot });
      ok = true;
      message = "Prices refreshed";
    } catch (err) {
      message = `Could not fetch the price catalog, keeping the last one: ${errorText(err)}`;
      console.error(`[harness] ${message}`);
    }
  }
  const catalog = await applyModelPrices();
  listsRefreshedAt = Date.now();
  const lists = await refreshProviderLists();
  return { ok, message, updated: catalog.updated + lists.updated, held: catalog.held + lists.held };
}

/** Fetches the catalog now, applies it, and reads the priced lists of global providers. One at a time; a second call joins the first. */
export function refreshModelPrices(): Promise<PriceRefresh> {
  running ??= refresh().finally(() => {
    running = undefined;
  });
  return running;
}

/** One look at the clock: a snapshot a day old (or none) is fetched again; a failing catalog does not stop the lists' daily turn. */
export async function refreshIfStale(now = Date.now()): Promise<void> {
  const fetchedAt = Date.parse((await loadCatalogSnapshot())?.fetched_at ?? "");
  if (config().modelPricesEnabled && (Number.isNaN(fetchedAt) || now - fetchedAt >= DAY_MS)) {
    await refreshModelPrices();
  } else if (now - listsRefreshedAt >= DAY_MS) {
    listsRefreshedAt = now;
    await refreshProviderLists();
  }
}

let timer: ReturnType<typeof setInterval> | undefined;

/** At start and then hourly, in the background: an unreachable catalog delays nothing. Not while it is off. */
export function startModelPriceRefresh(): void {
  if (timer || !config().modelPricesEnabled) return;
  const run = () => void refreshIfStale().catch((err: unknown) => console.error("[harness] model price refresh failed", err));
  run();
  timer = setInterval(run, CHECK_MS);
  timer.unref();
}
