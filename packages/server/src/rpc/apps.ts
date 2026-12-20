import type { ConnectRouter, HandlerContext } from "@connectrpc/connect";
import { connections } from "../apps/connections.ts";
import { identity } from "../apps/identity.ts";
import { need } from "../auth/roles.ts";
import { ChatAppService } from "../gen/harness/apps/v1/apps_pb.ts";
import { requirePrincipal } from "./context.ts";
import { guard } from "./errors.ts";

async function authorize(ctx: HandlerContext) {
  const { user } = await requirePrincipal(ctx);
  need(user, "providers.write");
  need(user, "users.read");
  need(user, "directory.read");
}

/** Attach authenticated chat settings to the shared Connect router. */
export function registerChatApps(router: ConnectRouter) {
  router.service(ChatAppService, {
    setLanguage: guard(async (req, ctx: HandlerContext) => {
      await identity.locale(await requirePrincipal(ctx), req.locale);
      return {};
    }),
    listApps: guard(async (_, ctx: HandlerContext) => {
      await authorize(ctx);
      return connections.list();
    }),
    connectTelegram: guard(async (req, ctx: HandlerContext) => {
      await authorize(ctx);
      return connections.connect(req);
    }),
    updateTelegram: guard(async (req, ctx: HandlerContext) => {
      await authorize(ctx);
      return connections.update(req.id, req.settings);
    }),
    disconnectApp: guard(async (req, ctx: HandlerContext) => {
      await authorize(ctx);
      return connections.disconnect(req.id);
    }),
  });
}
