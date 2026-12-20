import { defineConfig } from "nitro";
import { routes } from "./src/http/routes.ts";

export default defineConfig({
  // Routes are declared in one table (src/http/routes.ts) so tests can mount the same handlers.
  serverDir: false,
  features: { websocket: true },
  routeRules: {
    "/**": { headers: { "X-Robots-Tag": "noindex, nofollow, noarchive, nosnippet, noimageindex" } },
  },
  handlers: routes.map((r) => ({
    route: r.route,
    method: r.method?.toUpperCase() as "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | undefined,
    handler: r.handler,
  })),
  plugins: ["./src/http/plugins/bootstrap.ts"],
});
