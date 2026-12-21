import { setTimeout as delay } from "node:timers/promises";
import type { ConnectRouter, HandlerContext } from "@connectrpc/connect";
import { canAny, need } from "../auth/roles.ts";
import { removeHost } from "../cloud/removal.ts";
import { addHost, prepareHost } from "../cloud/registration.ts";
import { inspectHostKey } from "../cloud/ssh.ts";
import { planDisableHost, planReinstall, confirmPlan } from "../cloud/plans.ts";
import { bindSession, getSessionBinding } from "../cloud/binding.ts";
import { watchMetrics } from "../cloud/metrics.ts";
import { refreshFleet } from "../cloud/inventory.ts";
import { limitsFor, submit } from "../cloud/mutations.ts";
import { hostsFor, instancesFor, operationFor } from "../cloud/views.ts";
import { getCatalog } from "../cloud/catalog.ts";
import { listAccessTargets } from "../cloud/directory.ts";
import {
  AccessTargetKind, CloudService, OperationState,
  type BindSessionRequest, type GetSessionBindingRequest,
  type AddHostRequest, type ConfirmPlanRequest, type CreateInstanceRequest, type DeleteInstanceRequest,
  type GetInstanceLimitsRequest, type InspectHostKeyRequest, type ListAccessTargetsRequest,
  type PlanDisableHostRequest, type PlanReinstallRequest, type PrepareHostRequest, type RemoveHostRequest,
  type UpdateHostRequest, type UpdateInstanceRequest,
} from "../gen/harness/cloud/v1/cloud_pb.ts";
import { requirePrincipal } from "./context.ts";
import { ApiError, guard, toConnectError } from "./errors.ts";

const RECHECK_MS = 2_000;
const OPERATION_RECHECK_MS = 250;

async function* watch<T>(ctx: HandlerContext, read: () => Promise<T>, done?: (snapshot: T) => boolean) {
  let previous: string | undefined;
  try {
    while (!ctx.signal.aborted) {
      const snapshot = await read();
      const key = JSON.stringify(snapshot);
      if (key !== previous) {
        previous = key;
        yield snapshot;
      }
      if (done?.(snapshot)) return;
      await delay(done ? OPERATION_RECHECK_MS : RECHECK_MS, undefined, { signal: ctx.signal });
    }
  } catch (error) {
    if (!ctx.signal.aborted) throw toConnectError(error);
  }
}

/** Registers the authenticated Cloud machines API on the server router. */
export function registerCloudService(router: ConnectRouter): void {
  router.service(CloudService, {
    bindSession: guard(async (request: BindSessionRequest, ctx: HandlerContext) => {
      const { user } = await requirePrincipal(ctx);
      return bindSession(user.id, request.sessionId, request.instanceId, ctx.signal);
    }),
    getSessionBinding: guard(async (request: GetSessionBindingRequest, ctx: HandlerContext) => {
      const { user } = await requirePrincipal(ctx);
      return getSessionBinding(user.id, request.sessionId);
    }),
    getCatalog: guard(async (_request, ctx: HandlerContext) => {
      await requirePrincipal(ctx);
      return getCatalog(ctx.signal);
    }),
    listAccessTargets: guard(async (req: ListAccessTargetsRequest, ctx: HandlerContext) => {
      const { user } = await requirePrincipal(ctx);
      if (!canAny(user, ["cloud.instances.create", "cloud.instances.edit"])) need(user, "cloud.instances.edit");
      if (req.kind !== AccessTargetKind.USER && req.kind !== AccessTargetKind.GROUP) {
        throw new ApiError("invalid_request", "Select users or groups");
      }
      return listAccessTargets(req.kind === AccessTargetKind.USER ? "user" : "group", req.query, req.pageSize, req.pageToken);
    }),
    watchHosts: (_request, ctx) => {
      let first = true;
      return watch(ctx, async () => {
        need((await requirePrincipal(ctx)).user, "cloud.hosts.manage");
        if (first) await refreshFleet();
        first = false;
        return hostsFor();
      });
    },
    async *watchInstanceMetrics(request, ctx) {
      try {
        yield* watchMetrics(request.instanceId, ctx.signal, async () => (await requirePrincipal(ctx)).user);
      } catch (error) {
        if (!ctx.signal.aborted) throw toConnectError(error);
      }
    },
    watchInstances: (_request, ctx) => watch(ctx, async () => instancesFor((await requirePrincipal(ctx)).user)),
    watchOperation: (request, ctx) => watch(ctx,
      async () => operationFor((await requirePrincipal(ctx)).user, request.operationId),
      result => result.state === OperationState.SUCCEEDED || result.state === OperationState.FAILED),
    getInstanceLimits: guard(async (req: GetInstanceLimitsRequest, ctx: HandlerContext) => {
      need((await requirePrincipal(ctx)).user, req.instanceId === undefined ? "cloud.instances.create" : "cloud.instances.edit");
      return limitsFor(req);
    }),
    createInstance: guard(async (request: CreateInstanceRequest, ctx: HandlerContext) => {
      const { user } = await requirePrincipal(ctx);
      need(user, "cloud.instances.create");
      return submit(user.id, { kind: "create", request });
    }),
    updateInstance: guard(async (request: UpdateInstanceRequest, ctx: HandlerContext) => {
      const { user } = await requirePrincipal(ctx);
      need(user, "cloud.instances.edit");
      return submit(user.id, { kind: "update", request });
    }),
    planReinstall: guard(async (request: PlanReinstallRequest, ctx: HandlerContext) => {
      const { user } = await requirePrincipal(ctx);
      need(user, "cloud.instances.edit");
      return planReinstall(user.id, request);
    }),
    deleteInstance: guard(async (request: DeleteInstanceRequest, ctx: HandlerContext) => {
      const { user } = await requirePrincipal(ctx);
      need(user, "cloud.instances.delete");
      return submit(user.id, { kind: "delete", request });
    }),
    inspectHostKey: guard(async (request: InspectHostKeyRequest, ctx: HandlerContext) => {
      const { user } = await requirePrincipal(ctx);
      need(user, "cloud.hosts.manage");
      return inspectHostKey(user.id, request);
    }),
    prepareHost: guard(async (request: PrepareHostRequest, ctx: HandlerContext) => {
      const { user } = await requirePrincipal(ctx);
      need(user, "cloud.hosts.manage");
      return prepareHost(user.id, request);
    }),
    removeHost: guard(async (request: RemoveHostRequest, ctx: HandlerContext) => {
      const { user } = await requirePrincipal(ctx);
      need(user, "cloud.hosts.manage");
      return removeHost(user.id, request);
    }),
    addHost: guard(async (request: AddHostRequest, ctx: HandlerContext) => {
      const { user } = await requirePrincipal(ctx);
      need(user, "cloud.hosts.manage");
      return addHost(user.id, request);
    }),
    updateHost: guard(async (request: UpdateHostRequest, ctx: HandlerContext) => {
      const { user } = await requirePrincipal(ctx);
      need(user, "cloud.hosts.manage");
      return submit(user.id, { kind: "host", request });
    }),
    confirmPlan: guard(async (request: ConfirmPlanRequest, ctx: HandlerContext) => {
      const { user } = await requirePrincipal(ctx);
      need(user, request.confirmation.case === "eraseAndReinstallPlanId" ? "cloud.instances.edit" : "cloud.hosts.manage");
      return confirmPlan(user.id, request);
    }),
    planDisableHost: guard(async (request: PlanDisableHostRequest, ctx: HandlerContext) => {
      const { user } = await requirePrincipal(ctx);
      need(user, "cloud.hosts.manage");
      return planDisableHost(user.id, request);
    }),
  });
}
