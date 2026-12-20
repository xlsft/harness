import type { ConnectRouter, HandlerContext } from "@connectrpc/connect";
import { AgentService, type UpdateUserPreferencesRequest } from "../gen/harness/agent/v1/agent_pb.ts";
import { LibraryService, type SaveAutoMemoryFileRequest, type DeleteAutoMemoryFileRequest } from "../gen/harness/agent/v1/library_pb.ts";
import { ApiError } from "../lib/errors.ts";
import { webMemory, webPreferences } from "../services/web-preferences.ts";
import { requirePrincipal } from "./context.ts";
import { guard } from "./errors.ts";

async function browser(ctx: HandlerContext) {
  const p = await requirePrincipal(ctx);
  if (p.via !== "session" || ctx.requestHeader.has("authorization")) throw new ApiError("permission", "Browser session required");
  return p;
}

/** Expose only account operations from the client services. */
export function registerWebPreferences(router: ConnectRouter) {
  router.rpc(AgentService.method.getUserPreferences, guard(async (_, ctx: HandlerContext) => ({ preferences: await webPreferences(await browser(ctx)) })));
  router.rpc(AgentService.method.updateUserPreferences, guard(async (req: UpdateUserPreferencesRequest, ctx: HandlerContext) => {
    const p = await browser(ctx);
    const patch: Record<string, unknown> = {};
    for (const key of ["compactIdleSessions", "autoMemoryEnabled", "autoCompactPct", "deferBuiltinTools", "imageModel"] as const) {
      if (req[key] !== undefined) patch[key] = req[key];
    }
    if (req.modelTuning) {
      patch.speedTier = req.modelTuning.speedTier;
      patch.cacheTtl = req.modelTuning.cacheTtl;
    }
    if (!Object.keys(patch).length) throw new ApiError("invalid_request", "Unsupported account preference");
    return { preferences: await webPreferences(p, patch) };
  }));
  router.rpc(LibraryService.method.listAutoMemory, guard(async (_, ctx: HandlerContext) => ({ projects: [await webMemory(await browser(ctx))] })));
  router.rpc(LibraryService.method.saveAutoMemoryFile, guard(async (req: SaveAutoMemoryFileRequest, ctx: HandlerContext) => ({ project: await webMemory(await browser(ctx), req) })));
  router.rpc(LibraryService.method.deleteAutoMemoryFile, guard(async (req: DeleteAutoMemoryFileRequest, ctx: HandlerContext) => ({ project: await webMemory(await browser(ctx), req) })));
}
