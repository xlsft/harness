import { config } from "../../env.ts";
import { api } from "../util.ts";

// Hugging Face resolves the public client ID over HTTPS. Keep the device callback alongside the hosted one.
export default api(() => ({
  client_id: new URL("/.well-known/oauth-cimd", config().publicUrl).href,
  client_name: "Harness",
  redirect_uris: ["http://127.0.0.1/auth/callback", ...(config().publicUrl.startsWith("https://") ? [new URL("/api/subscriptions/callback", config().publicUrl).href] : [])],
  token_endpoint_auth_method: "none",
}));
