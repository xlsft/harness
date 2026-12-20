import { getCookie } from "h3";
import { config } from "../../env.ts";
import { ApiError } from "../../lib/errors.ts";
import { connectSubscription } from "../../services/providers.ts";
import { startSubscription, subscriptionOptions } from "../../services/subscriptions.ts";
import { api, json, readJson, requirePrincipal } from "../util.ts";

const COOKIE = "harness-plan";
export default api(async (event) => {
  const principal = await requirePrincipal(event);
  if (principal.via !== "session") throw new ApiError("permission", "Browser session required");
  const origin = new URL(config().publicUrl);
  const url = new URL(event.req.url);
  const flags = "; Path=/; HttpOnly; SameSite=Lax" + (origin.protocol === "https:" ? "; Secure" : "");
  if (url.pathname === "/api/subscriptions") {
    if (event.req.method === "GET") return subscriptionOptions(principal.user);
    if (event.req.method !== "POST" || event.req.headers.get("origin") !== origin.origin) throw new ApiError("permission", "Invalid origin");
    const { provider } = await readJson<{ provider: string }>(event);
    const result = await startSubscription(principal.user, provider);
    return json({ url: result.url }, 200, { "set-cookie": COOKIE + "=" + result.cookie + "; Max-Age=300" + flags });
  }
  const target = new URL("/?settings=models", origin);
  try {
    await connectSubscription(principal.user, getCookie(event, COOKIE) ?? "", url);
  } catch {
    // Keep provider errors and authorization codes out of both the return URL and logs.
    target.searchParams.set("subscription", "failed");
  }
  return new Response(null, { status: 303, headers: {
    location: target.href, "cache-control": "no-store", "referrer-policy": "no-referrer",
    "set-cookie": COOKIE + "=; Max-Age=0" + flags,
  } });
});
