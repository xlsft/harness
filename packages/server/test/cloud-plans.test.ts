import { limitsFor, submit } from "../src/cloud/mutations.ts";
import { clientForHost } from "../src/cloud/host.ts";
import { reconcileTransfers } from "../src/cloud/transfers.ts";
import { create } from "@bufbuild/protobuf";
import { eq } from "drizzle-orm";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { confirmPlan, planDisableHost, planReinstall } from "../src/cloud/plans.ts";
import { closeDb, ensureDb, getDb, schema } from "../src/db/index.ts";
import { resetConfig } from "../src/env.ts";
import { UpdateHostRequestSchema, ConfirmPlanRequestSchema, GetInstanceLimitsRequestSchema, PlanDisableHostRequestSchema, PlanReinstallRequestSchema } from "../src/gen/harness/cloud/v1/cloud_pb.ts";

vi.mock(import("../src/cloud/host.ts"), async original => ({
  ...await original(), clientForHost: vi.fn(), transferAddress: async () => "public",
}));
vi.mock("../src/cloud/reconcile.ts", () => ({ reconcile: vi.fn() }));
vi.mock("../src/cloud/inventory.ts", () => ({
  refreshFleet: async () => new Map([
    ["local", { imageIds: ["debian-12", "debian-13"], supportsInternetPolicy: true }],
    ["other", { imageIds: ["debian-12"], supportsInternetPolicy: true }],
  ]),
}));

const dir = mkdtempSync(join(tmpdir(), "plans-"));
const { cloudHost: hosts, cloudInstance: instances, cloudPlan: plans, cloudOperation: operations } = schema;
const local = {
  id: "local", revision: "r1", name: "Local", customName: false, enabled: true, online: true, engineId: "gvisor",
  hardwareVcpu: 4, hardwareRamGib: 8, hardwareDiskGib: 100, vcpu: 4, ramGib: 8, diskGib: 90,
};
const guest = {
  id: "dev", hostId: "local", name: "Dev", revision: "v1", imageId: "debian-12",
  state: "running", operationId: "created", allowInternet: true, userIds: ["alice"], groupIds: [], softwareIds: [],
  vcpu: 2, ramGib: 2, diskGib: 32,
};
const reinstall = create(PlanReinstallRequestSchema, {
  instanceId: guest.id, revision: guest.revision, imageId: "debian-13", changes: { name: "Renamed", access: {} },
});
const disable = create(PlanDisableHostRequestSchema, { hostId: local.id, revision: local.revision });
function confirm(value: string, kind: "eraseAndReinstallPlanId" | "moveAndDisablePlanId", requestId = "request") {
  return create(ConfirmPlanRequestSchema, { requestId, confirmation: { case: kind, value } });
}

beforeAll(async () => {
  vi.stubEnv("HARNESS_DATA_DIR", dir);
  vi.stubEnv("DATABASE_URL", "memory://");
  resetConfig();
  await ensureDb();
});
beforeEach(async () => {
  const db = getDb();
  await db.delete(operations);
  await db.delete(plans);
  await db.delete(instances);
  await db.delete(hosts);
  await db.insert(hosts).values([local, { ...local, id: "other", name: "Other" }]);
  await db.insert(instances).values(guest);
});
afterAll(async () => {
  await closeDb();
  resetConfig();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

it("binds the reviewed reinstall to its operator, action and idempotency key", async () => {
  const preview = await planReinstall("owner", reinstall);
  expect(preview).toMatchObject({ instanceName: "Dev", currentImageId: "debian-12", targetImageId: "debian-13" });
  const action = confirm(preview.plan.id, "eraseAndReinstallPlanId");
  await expect(confirmPlan("stranger", action)).rejects.toMatchObject({ type: "conflict" });
  await expect(confirmPlan("owner", confirm(preview.plan.id, "moveAndDisablePlanId"))).rejects.toMatchObject({ type: "conflict" });
  expect(await getDb().select().from(instances)).toEqual([guest]);
  const result = await confirmPlan("owner", action);
  expect(await confirmPlan("owner", action)).toEqual(result);
  await expect(confirmPlan("owner", confirm(preview.plan.id, "eraseAndReinstallPlanId", "another"))).rejects.toMatchObject({ type: "conflict" });
  await expect(confirmPlan("owner", confirm("different", "eraseAndReinstallPlanId"))).rejects.toMatchObject({ type: "conflict" });
  expect(await getDb().select().from(plans)).toEqual([]);
  expect(await getDb().select().from(operations)).toMatchObject([{
    id: result.operationId, kind: "reinstall", state: "pending",
    pendingEdit: { target: { imageId: "debian-13", name: "Renamed", userIds: [] } },
  }]);
  expect(await getDb().select().from(instances)).toMatchObject([{ state: "reinstalling", imageId: "debian-12", userIds: ["alice"] }]);
});

it("rejects expired and stale plans before any operation or resource mutation", async () => {
  const expired = await planReinstall("owner", reinstall);
  await getDb().update(plans).set({ expiresAt: new Date(0) });
  await expect(confirmPlan("owner", confirm(expired.plan.id, "eraseAndReinstallPlanId"))).rejects.toMatchObject({ type: "conflict" });
  const evacuation = await planDisableHost("owner", disable);
  await getDb().update(hosts).set({ revision: "r2" }).where(eq(hosts.id, "other"));
  await expect(confirmPlan("owner", confirm(evacuation.plan!.id, "moveAndDisablePlanId"))).rejects.toMatchObject({ type: "conflict" });
  expect(await getDb().select().from(instances)).toEqual([guest]);
  expect(await getDb().select().from(operations)).toEqual([]);
});

it("does not authorize incomplete moves or substitute an incompatible host", async () => {
  await getDb().update(hosts).set({ engineId: "other" }).where(eq(hosts.id, "other"));
  const result = await planDisableHost("owner", disable);
  expect(result.plan).toBeUndefined();
  expect(result.moves).toMatchObject([{ instanceId: "dev", destinationHostId: undefined }]);
  expect(await getDb().select().from(plans)).toEqual([]);
});

it("reserves exactly one reviewed transfer and blocks concurrent plans", async () => {
  const alternative = await planReinstall("owner", reinstall);
  const result = await planDisableHost("owner", disable);
  expect(result.moves).toMatchObject([{ instanceId: "dev", destinationHostId: "other" }]);
  const action = confirm(result.plan!.id, "moveAndDisablePlanId");
  const [one, two] = await Promise.all([confirmPlan("owner", action), confirmPlan("owner", action)]);
  expect(one).toEqual(two);
  expect((await limitsFor(create(GetInstanceLimitsRequestSchema))).maximum).toEqual({ vcpu: 2, ramGib: 6, diskGib: 58 });
  await expect(confirmPlan("owner", confirm(alternative.plan.id, "eraseAndReinstallPlanId", "next"))).rejects.toMatchObject({ type: "conflict" });
  expect(await getDb().select().from(operations)).toMatchObject([{
    kind: "disable", transfer: { phase: "copy", moves: [{ instanceId: "dev", destinationHostId: "other" }] },
  }]);
  expect(await getDb().select().from(instances)).toMatchObject([{ state: "moving", hostId: "local" }]);
  expect(await getDb().select().from(hosts).where(eq(hosts.id, local.id))).toEqual([local]);
});

it("requires review even for an empty host and defers edits until confirmation", async () => {
  const limits = { vcpu: 2, ramGib: 4, diskGib: 50 };
  const result = await planDisableHost("owner", create(PlanDisableHostRequestSchema, { hostId: "other", revision: "r1", limits }));
  expect(result.moves).toEqual([]);
  expect(result.plan?.id).toBeTruthy();
  expect(await getDb().select().from(hosts).where(eq(hosts.id, "other"))).toMatchObject([{ enabled: true, diskGib: 90 }]);
  await confirmPlan("owner", confirm(result.plan!.id, "moveAndDisablePlanId"));
  expect(await getDb().select().from(operations)).toMatchObject([{ kind: "disable", state: "succeeded", transfer: { moves: [], limits } }]);
  expect(await getDb().select().from(hosts).where(eq(hosts.id, "other"))).toMatchObject([{ enabled: false, ...limits }]);
});

it("rejects a same-image reinstall, disk shrink and an unknown access target", async () => {
  const init = { instanceId: guest.id, revision: guest.revision, imageId: "debian-13" };
  await expect(planReinstall("owner", create(PlanReinstallRequestSchema, { ...init, imageId: guest.imageId })))
    .rejects.toMatchObject({ type: "invalid_request" });
  await expect(planReinstall("owner", create(PlanReinstallRequestSchema, {
    ...init, changes: { limits: { vcpu: 1, ramGib: 1, diskGib: 12 } },
  }))).rejects.toMatchObject({ type: "quota_exceeded" });
  await expect(planReinstall("owner", create(PlanReinstallRequestSchema, {
    ...init, changes: { access: { userIds: ["missing"] } },
  }))).rejects.toMatchObject({ type: "invalid_request" });
  expect(await getDb().select().from(plans)).toEqual([]);
});

it("reserves space for the replacement disk before authorizing data loss", async () => {
  await getDb().update(hosts).set({ diskGib: 63 }).where(eq(hosts.id, "local"));
  await expect(planReinstall("owner", reinstall)).rejects.toMatchObject({ type: "quota_exceeded" });
  expect(await getDb().select().from(plans)).toEqual([]);
  await getDb().update(hosts).set({ diskGib: 64 }).where(eq(hosts.id, "local"));
  const { plan } = await planReinstall("owner", reinstall);
  await confirmPlan("owner", confirm(plan.id, "eraseAndReinstallPlanId"));
  expect(await getDb().select().from(instances)).toMatchObject([{ diskGib: 64 }]);
  expect(await getDb().select().from(operations)).toMatchObject([{ pendingEdit: { previous: { diskGib: 32 }, target: { diskGib: 32 } } }]);
});

describe("evacuation worker", () => {
  async function transfer(allowInternet = true) {
    await getDb().update(instances).set({ allowInternet }).where(eq(instances.id, guest.id));
    const review = await planDisableHost("owner", disable);
    const { operationId } = await confirmPlan("owner", confirm(review.plan!.id, "moveAndDisablePlanId"));
    const log: string[] = [];
    let received = false;
    let running = false;
    const source = {
      stop: vi.fn(async () => { log.push("stop"); }),
      send: vi.fn(async ({ probeOnly, address }: { probeOnly?: boolean; address: string }) => {
        log.push((probeOnly ? "probe-" : "send-") + address);
        if (address !== "private") throw new Error("route unreachable");
        if (!probeOnly) received = true;
      }),
      status: async () => ({ running: false, diskGib: 32 }),
      ensure: async () => { log.push("restore"); return { }; },
      delete: vi.fn(async () => {
        const [current] = await getDb().select().from(instances);
        log.push("delete-source-" + current!.hostId);
      }),
    };
    const destination = {
      inspect: vi.fn(async () => ({ supportsInternetPolicy: true })),
      receive: vi.fn(async () => ({ port: 22, token: "ephemeral", fingerprint: "pin", addresses: ["private"], complete: received })),
      ensure: vi.fn(async () => { running = true; log.push("start"); }),
      status: async () => ({ running, diskGib: 32, allowInternet }),
      delete: vi.fn(async () => { log.push("discard"); }),
    };
    vi.mocked(clientForHost).mockImplementation(async id => (id === "local" ? source : destination) as unknown as Awaited<ReturnType<typeof clientForHost>>);
    return { source, destination, log, operationId };
  }

  it("probes before stopping, selects a reachable route and commits placement before deleting", async () => {
    const { log, destination } = await transfer(false);
    await reconcileTransfers(new AbortController().signal);
    expect(destination.receive).toHaveBeenCalledWith(expect.objectContaining({ target: expect.objectContaining({ allowInternet: false }) }), expect.anything());
    expect(destination.ensure).toHaveBeenCalledWith(expect.objectContaining({ allowInternet: false }), expect.anything());
    expect(log).toEqual(["probe-public", "probe-private", "stop", "send-private", "start", "delete-source-other"]);
    expect(await getDb().select().from(operations)).toMatchObject([{ state: "succeeded" }]);
    expect(await getDb().select().from(hosts).where(eq(hosts.id, "local"))).toMatchObject([{ enabled: false }]);
    expect(await getDb().select().from(instances)).toMatchObject([{ state: "running", hostId: "other" }]);
  });

  it("keeps an offline instance on its source when the destination loses policy support", async () => {
    const { source, destination } = await transfer(false);
    destination.inspect.mockResolvedValue({ supportsInternetPolicy: false });
    await reconcileTransfers(new AbortController().signal);
    expect(source.stop).not.toHaveBeenCalled();
    expect(destination.receive).not.toHaveBeenCalled();
    expect(await getDb().select().from(instances)).toMatchObject([{ state: "running", hostId: "local", allowInternet: false }]);
  });

  it("does not stop a source when the preflight cannot connect", async () => {
    const { source } = await transfer();
    source.send.mockRejectedValue(new Error("denied"));
    await reconcileTransfers(new AbortController().signal);
    expect(source.stop).not.toHaveBeenCalled();
    expect(await getDb().select().from(operations)).toMatchObject([{ state: "failed", failure: "transfer_unreachable" }]);
    expect(await getDb().select().from(instances)).toMatchObject([{ state: "running", hostId: "local" }]);
  });

  it("rolls back only disks owned by the failed transfer and restores the originals", async () => {
    const { source, destination, operationId } = await transfer();
    source.send.mockImplementation(async ({ probeOnly }) => { if (!probeOnly) throw new Error("copy failed"); });
    let restored = false;
    source.status = async () => ({ running: restored, diskGib: 32 });
    source.ensure = async () => { restored = true; return {}; };
    await reconcileTransfers(new AbortController().signal);
    expect(destination.delete).toHaveBeenCalledWith({ instanceId: guest.id, transferId: operationId }, expect.anything());
    expect(restored).toBe(true);
    expect(source.delete).not.toHaveBeenCalled();
    expect(await getDb().select().from(operations)).toMatchObject([{ state: "failed", failure: "transfer_failed" }]);
    expect(await getDb().select().from(instances)).toMatchObject([{ state: "running", hostId: "local" }]);
  });

  it("retries cleanup after losing the response without copying twice", async () => {
    const { source } = await transfer();
    source.delete.mockRejectedValueOnce(new Error("offline"));
    const signal = new AbortController().signal;
    await reconcileTransfers(signal);
    expect(await getDb().select().from(operations)).toMatchObject([{ state: "running", transfer: { phase: "cleanup" } }]);
    await reconcileTransfers(signal);
    expect(source.stop).toHaveBeenCalledOnce();
    expect(source.delete).toHaveBeenCalledTimes(2);
    expect(await getDb().select().from(operations)).toMatchObject([{ state: "succeeded" }]);
  });
});

it.each(["local", "other"])("renames %s without changing placement or accepting conflicting names", async hostId => {
  const rename = (name: string) => submit("alice", { kind: "host", request: create(UpdateHostRequestSchema, {
    hostId, name, requestId: name.trim() || "empty", revision: "r1",
  }) });
  await expect(rename("   ")).rejects.toThrow("Invalid host name");
  await expect(rename(hostId === "local" ? "OTHER" : "LOCAL")).rejects.toThrow("already in use");
  await rename("  Runner  ");
  const [updated] = await getDb().select().from(hosts).where(eq(hosts.id, hostId));
  expect(updated).toMatchObject({ name: "Runner", customName: true, enabled: true, vcpu: 4 });
  await expect(rename("Stale")).rejects.toThrow("Host has changed");
});
