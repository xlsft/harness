import { eq } from "drizzle-orm";
import { ensureDb, getDb, schema } from "../db/index.ts";
import { ApiError } from "../lib/errors.ts";

/** Audiences supported by provider visibility settings. */
export type Audience = "everyone" | "selected" | "admins";

/** Audience and explicitly selected users. */
export interface Visibility {
  audience: Audience;
  user_ids: string[];
}

/** Visibility overrides keyed by provider. */
export type StoredPolicies = Record<string, { balance?: Visibility; limits?: Visibility }>;

const POLICY_KEY = "provider_limits_policy";
const BUDGET_KEY = "provider_budgets";
const ESTIMATE_KEY = "provider_balance_estimates";

async function readSetting<T>(key: string, fallback: T): Promise<T> {
  await ensureDb();
  const r = await getDb().query.setting.findFirst({ where: eq(schema.setting.key, key) });
  return (r?.value as T | undefined) ?? fallback;
}

async function writeSetting(key: string, value: unknown): Promise<void> {
  await ensureDb();
  const now = new Date();
  await getDb()
    .insert(schema.setting)
    .values({ key, value, updatedAt: now })
    .onConflictDoUpdate({ target: schema.setting.key, set: { value, updatedAt: now } });
}

/** @returns Visibility overrides keyed by provider. */
export async function loadPolicies(): Promise<StoredPolicies> {
  return readSetting<StoredPolicies>(POLICY_KEY, {});
}

/**
 * @param policies Provider visibility overrides to persist.
 * @returns Completion of the settings update.
 */
export async function savePolicies(policies: StoredPolicies): Promise<void> {
  await writeSetting(POLICY_KEY, policies);
}

/** @returns Configured monthly budgets in USD by provider. */
export async function loadBudgets(): Promise<Record<string, number>> {
  return readSetting<Record<string, number>>(BUDGET_KEY, {});
}

/**
 * @param providerId Provider whose monthly budget changes.
 * @param monthlyUsd Budget in USD, or undefined to remove it.
 * @returns Completion of the settings update.
 */
export async function setBudget(providerId: string, monthlyUsd: number | undefined): Promise<void> {
  if (monthlyUsd !== undefined && (!Number.isFinite(monthlyUsd) || monthlyUsd < 0)) {
    throw new ApiError("invalid_request", "monthly_usd must be a non-negative number");
  }
  const budgets = await loadBudgets();
  if (monthlyUsd === undefined) delete budgets[providerId];
  else budgets[providerId] = monthlyUsd;
  await writeSetting(BUDGET_KEY, budgets);
}

/** What someone entered as a provider's balance: `amount` USD left at `since` (RFC 3339, UTC). */
export interface BalanceEstimate {
  amount: number;
  since: string;
}

/** @returns Manually entered starting balances by provider. */
export async function loadBalanceEstimates(): Promise<Record<string, BalanceEstimate>> {
  return readSetting<Record<string, BalanceEstimate>>(ESTIMATE_KEY, {});
}

/**
 * @param providerId Provider whose starting balance changes.
 * @param estimate Amount and timestamp, or undefined to clear it.
 * @returns Completion of the settings update.
 */
export async function setBalanceEstimate(providerId: string, estimate: BalanceEstimate | undefined): Promise<void> {
  const estimates = await loadBalanceEstimates();
  if (estimate === undefined && !(providerId in estimates)) return;
  if (estimate === undefined) delete estimates[providerId];
  else estimates[providerId] = estimate;
  await writeSetting(ESTIMATE_KEY, estimates);
}
