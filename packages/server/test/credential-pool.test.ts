import { describe, expect, it } from "vitest";
import { acquireCredential } from "../src/services/credentialPool.ts";
import { combineBalances, combineWindows } from "../src/limits/pool.ts";
import { getBalance } from "../src/limits/balance.ts";
import { resolveCacheId } from "../src/limits/cache.ts";

describe("provider key pools", () => {
  it("uses the least active key, rotates equal loads and releases once", () => {
    const keys = ["a", "b"].map(id => ({ id, key: id }));
    const first = acquireCredential(keys);
    const second = acquireCredential(keys);
    expect(first.credential.id).toBe("a");
    expect(second.credential.id).toBe("b");
    second.release();
    const next = acquireCredential(keys);
    expect(next.credential.id).toBe("b");
    second.release();
    first.release();
    const fourth = acquireCredential(keys);
    expect(fourth.credential.id).toBe("a");
    fourth.release();
    next.release();
    const last = acquireCredential(keys);
    expect(last.credential.id).toBe("b");
    last.release();
  });

  it("adds remaining percentages per matching window without changing normalized warnings", () => {
    const window = { label: "5h", used_percent: 25, remaining: 3, limit: 4, resets_at: "" };
    const weekly = { ...window, label: "weekly", used_percent: 90 };
    expect(combineWindows([[window], [window, weekly], [window]])).toMatchObject([
      { label: "5h", remaining_percent: 225, used_percent: 25, limit: 12, remaining: 9, reporting_keys: 3, enabled_keys: 3 },
      { label: "weekly", remaining_percent: 10, used_percent: 90, reporting_keys: 1, enabled_keys: 3 },
    ]);
  });

  it("combines remaining OpenRouter credits, clamping negative balances before addition", async () => {
    const baseUrl = "https://openrouter.ai/api/v1";
    const readings = await Promise.all(["a1234", "b1234", "c1234"].map(apiKey => getBalance({
      id: resolveCacheId("example", apiKey), apiKey, baseUrl, allowPrivateNetwork: false,
    }, async url => Response.json({ data: url.endsWith("/credits")
      ? { total_credits: 77, total_usage: apiKey === "a1234" ? 100 : 70 }
      : { limit: 20, limit_remaining: apiKey === "c1234" ? 3 : 20 } }))!));
    expect(combineBalances([readings[0]!])?.balance).toBe(0);
    expect(combineBalances(readings)?.total).toBeUndefined();
    expect(combineBalances(readings)?.used).toBeUndefined();
    expect(combineBalances(readings)).toMatchObject({ balance: 10, reporting_keys: 3, enabled_keys: 3 });
    expect(combineBalances([readings[1]!, { ...readings[1]!, error: "bad key" }])).toMatchObject({ balance: 7, reporting_keys: 1, enabled_keys: 2 });
    expect(combineBalances([readings[1]!, { ...readings[1]!, currency: "CNY" }])?.balance).toBeUndefined();
  });
});
