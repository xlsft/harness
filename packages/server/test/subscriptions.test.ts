import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, schema } from "../src/db/index.ts";
import { addProviderCredential, loadProviderRuntime, updateProvider } from "../src/services/providers.ts";
import { ADMIN, signIn, startTestServer, type TestServer } from "./helpers/server.ts";

let ts: TestServer;
let cookie: string;
beforeAll(async () => {
  ts = await startTestServer();
  cookie = await signIn(ts.url, ADMIN.email, ADMIN.password);
});
afterAll(async () => { await ts.close(); });

it("requires a browser session and the configured origin before issuing a proof key", async () => {
  const url = ts.url + "/api/subscriptions";
  expect((await fetch(url)).status).toBe(401);
  expect((await fetch(url, { method: "POST", headers: { cookie, origin: "https://example.com" } })).status).toBe(403);
});

it("checks browser state, stores encrypted personal grants and refreshes once for concurrent requests", async () => {
  vi.stubEnv("HARNESS_HF_CLIENT_ID", "test-public-client");
  const request = fetch;
  const tokens = vi.fn().mockImplementationOnce(() => Response.json({
    access_token: "first-access", refresh_token: "private-refresh", expires_in: 1, scope: "inference-api",
  })).mockImplementationOnce(() => Response.json({ access_token: "second-access", expires_in: 3600 }));
  vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) => String(url) === "https://huggingface.co/oauth/token" ? tokens(init) : request(url, init));
  try {
    const result = await request(ts.url + "/api/subscriptions", {
      method: "POST", headers: { cookie, origin: ts.url }, body: JSON.stringify({ provider: "huggingface" }),
    });
    expect(result.status).toBe(200);
    const browser = cookie + "; " + result.headers.get("set-cookie")!.split(";")[0];
    const url = new URL((await result.json()).url);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    const callback = (state: string) => request(ts.url + "/api/subscriptions/callback?code=grant&state=" + state, {
      redirect: "manual", headers: { cookie: browser },
    });
    expect((await callback("wrong")).headers.get("location")).toContain("failed");
    expect(tokens).not.toHaveBeenCalled();
    expect((await callback(url.searchParams.get("state")!)).headers.get("location")).toBe(ts.url + "/?settings=models");
    const row = await getDb().query.provider.findFirst({ where: eq(schema.provider.presetId, "oauth-huggingface") });
    expect(row?.ownerUserId).toBeTruthy();
    expect(JSON.stringify(row)).not.toContain("private-refresh");
    const owner = { userId: row!.ownerUserId! };
    await expect(updateProvider(row!.id, { base_url: "https://example.com" }, owner)).rejects.toThrow("fixed");
    await expect(addProviderCredential(row!.id, { api_key: "key" }, owner)).rejects.toThrow("Reconnect");
    const providers = await Promise.all([loadProviderRuntime(row!.id), loadProviderRuntime(row!.id)]);
    expect(providers.map(p => p.apiKey)).toEqual(["second-access", "second-access"]);
    expect(tokens).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

it("rejects ChatGPT authorization even on loopback", async () => {
  const response = await fetch(ts.url + "/api/subscriptions", {
    method: "POST", headers: { cookie, origin: ts.url }, body: JSON.stringify({ provider: "chatgpt" }),
  });
  expect(response.ok).toBe(false);
  expect(response.headers.has("set-cookie")).toBe(false);
});
