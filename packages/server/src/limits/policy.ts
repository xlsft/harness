/**
 * Who sees a global provider's limits: two independent policies per provider (the balance, and the limits:
 * spend and rate-limit windows), each "everyone" (the default), "selected" users or "admins" only. Admins
 * always see both. Personal providers have no policy at all: only their owner sees their limits, and the admin
 * calls here refuse them as not found.
 *
 * Stored in the `setting` table under "provider_limits_policy"; monthly budgets under "provider_budgets", the starting
 * amounts of estimated balances (limits/service.ts) under "provider_balance_estimates", which the balance policy covers.
 */
import { loadPolicies, savePolicies, type StoredPolicies, type Visibility } from "./settings.ts";
import { can } from "../auth/roles.ts";
import { ApiError } from "../lib/errors.ts";
import type { PublicUser } from "../services/devices.ts";
import { getProvider, listProviders } from "../services/providers.ts";

export interface ProviderPolicy {
  provider_id: string;
  balance: Visibility;
  limits: Visibility;
}

const MAX_SELECTED = 1000;

const EVERYONE: Visibility = { audience: "everyone", user_ids: [] };

export function policyOf(stored: StoredPolicies, providerId: string): ProviderPolicy {
  const p = stored[providerId];
  return { provider_id: providerId, balance: p?.balance ?? EVERYONE, limits: p?.limits ?? EVERYONE };
}

/** Whether `user` passes one visibility policy of a global provider. */
export function allowed(v: Visibility, user: PublicUser): boolean {
  if (can(user, "providers.write")) return true;
  if (v.audience === "admins") return false;
  if (v.audience === "selected") return v.user_ids.includes(user.id);
  return true;
}

function validVisibility(v: Partial<Visibility> | undefined): Visibility {
  if (!v) return EVERYONE;
  const audience = v.audience ?? "everyone";
  if (audience !== "everyone" && audience !== "selected" && audience !== "admins") throw new ApiError("invalid_request", "Unknown audience");
  const ids = audience === "selected" ? [...new Set((v.user_ids ?? []).filter((id) => typeof id === "string" && id))] : [];
  if (ids.length > MAX_SELECTED) throw new ApiError("invalid_request", `At most ${MAX_SELECTED} selected users`);
  return { audience, user_ids: ids };
}

/** Every global LLM provider's policy (admin API). */
export async function listPolicies(): Promise<ProviderPolicy[]> {
  const stored = await loadPolicies();
  return (await listProviders()).filter((p) => p.group === "llm").map((p) => policyOf(stored, p.id));
}

/** Replaces a global LLM provider's policy (admin API). A personal provider is not found. */
export async function setPolicy(input: { provider_id: string; balance?: Partial<Visibility>; limits?: Partial<Visibility> }): Promise<ProviderPolicy> {
  const p = await getProvider(input.provider_id, null);
  if (p.group !== "llm") throw new ApiError("not_found", `Provider ${input.provider_id} not found`);
  const next = { balance: validVisibility(input.balance), limits: validVisibility(input.limits) };
  const stored = await loadPolicies();
  if (next.balance.audience === "everyone" && next.limits.audience === "everyone") delete stored[p.id];
  else stored[p.id] = next;
  await savePolicies(stored);
  return { provider_id: p.id, ...next };
}
