import { config } from "../../env.ts";
import { api } from "../util.ts";

// Hugging Face resolves the public client ID over HTTPS. The browser returns to the device.
export default api(() => ({
  client_id: new URL("/.well-known/oauth-cimd", config().publicUrl).href,
  client_name: "Harness",
  redirect_uris: ["http://127.0.0.1/auth/callback"],
  token_endpoint_auth_method: "none",
}));
