import { create } from "@bufbuild/protobuf";
import { eq } from "drizzle-orm";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { clientForHost, openRegistration, transferAddress } from "../src/cloud/host.ts";
import { removeHost } from "../src/cloud/removal.ts";
import { addHost, prepareHost, recoverRegistrations } from "../src/cloud/registration.ts";
import { hostsFor, operationFor } from "../src/cloud/views.ts";
import { closeDb, ensureDb, getDb, schema } from "../src/db/index.ts";
import { resetConfig } from "../src/env.ts";
import { AddHostRequestSchema, OperationState, PrepareHostRequestSchema, RemoveHostRequestSchema, ResourcesSchema } from "../src/gen/harness/cloud/v1/cloud_pb.ts";

const { connectPinned, bootstrap, uninstall, inspect, end, verifyLocalServer } = vi.hoisted(() => ({
  connectPinned: vi.fn(), bootstrap: vi.fn(), uninstall: vi.fn(), inspect: vi.fn(), end: vi.fn(), verifyLocalServer: vi.fn(),
}));
vi.mock("../src/cloud/ssh.ts", () => ({ connectPinned, verifyLocalServer }));
vi.mock("../src/cloud/bootstrap.ts", () => ({ bootstrap, uninstall }));
vi.mock("../src/cloud/host.ts", async importOriginal => ({
  ...await importOriginal<typeof import("../src/cloud/host.ts")>(),
  connectRemoteHost: () => ({ inspect }),
}));

const dir = mkdtempSync(join(tmpdir(), "registration-"));
const { cloudHost: hosts, cloudOperation: operations, cloudRegistration: registrations } = schema;
const owner = { id: "owner", role: "admin" };
const request = create(PrepareHostRequestSchema, {
  requestId: "prepare", inspectionId: "review", confirmedFingerprintSha256: "pin",
  username: "root", password: "secret-password", engineId: "gvisor",
});
const report = { engineId: "gvisor", vcpu: 4, ramGib: 8, diskCapacityGib: 101, diskFreeGib: 99, unavailableReasons: [] };

beforeAll(async () => {
  vi.stubEnv("HARNESS_DATA_DIR", dir);
  vi.stubEnv("DATABASE_URL", "memory://");
  resetConfig();
  await ensureDb();
});
beforeEach(async () => {
  vi.clearAllMocks();
  connectPinned.mockResolvedValue({ client: { end }, address: "Host.test" });
  bootstrap.mockImplementation(async (_client, _address, persist) => {
    const keys = { origin: "https://host.test", cert: "cert", key: "secret-key", ca: "ca" };
    await persist(keys);
    return keys;
  });
  inspect.mockResolvedValue(report);
  const db = getDb();
  await db.delete(registrations);
  await db.delete(operations);
  await db.delete(schema.cloudInstance);
  await db.delete(hosts);
});
afterAll(async () => {
  await closeDb();
  resetConfig();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

async function finish(operationId: string, state = OperationState.SUCCEEDED) {
  return vi.waitFor(async () => {
    const result = await operationFor(owner, operationId);
    expect(result.state).toBe(state);
    return result;
  }, { timeout: 4000 });
}

async function prepare(input = request) {
  const { operationId } = await prepareHost(owner.id, input);
  const { preparedHost } = await finish(operationId);
  expect(preparedHost).toMatchObject({
    address: "host.test", engineId: "gvisor", hardware: { vcpu: 4, ramGib: 8, diskGib: 101 },
    defaultLimits: { vcpu: 4, ramGib: 8, diskGib: 90 },
  });
  return create(AddHostRequestSchema, { requestId: "add", name: "External", registrationId: preparedHost!.registrationId });
}

it("admits an encrypted external host exactly once and keeps its identity after the token expires", async () => {
  const input = await prepare();
  const { operationId } = await prepareHost(owner.id, { ...request, password: "ignored" });
  expect(bootstrap).toHaveBeenCalledTimes(1);
  expect(end).toHaveBeenCalledOnce();
  const manager = await operationFor({ id: "admin2", role: "admin" }, operationId);
  expect(manager.state).toBe(OperationState.SUCCEEDED);
  expect(manager.preparedHost).toBeUndefined();
  await expect(operationFor({ id: "other", role: "user" }, operationId)).rejects.toMatchObject({ type: "permission" });
  await expect(addHost("other", input)).rejects.toMatchObject({ type: "conflict" });
  await expect(hostsFor()).resolves.toEqual({ hosts: [] });
  const [a, b] = await Promise.all([addHost(owner.id, input), addHost(owner.id, input)]);
  expect(a).toEqual(b);
  expect((await operationFor(owner, operationId)).preparedHost).toBeUndefined();
  await expect(addHost(owner.id, { ...input, requestId: "another" })).rejects.toMatchObject({ type: "conflict" });
  await expect(addHost(owner.id, { ...input, name: "changed" })).rejects.toMatchObject({ type: "conflict" });
  const view = await hostsFor();
  expect(view.hosts).toMatchObject([{
    id: a.hostId, address: "host.test", enabled: true, online: true, limits: { vcpu: 4, ramGib: 8, diskGib: 90 },
  }]);
  const db = getDb();
  const [row] = await db.update(registrations).set({ expiresAt: new Date(0) }).returning();
  if (!row) throw new Error("Missing bound registration");
  expect(JSON.stringify([view, row, await db.select().from(operations)])).not.toContain("secret-");
  expect(() => openRegistration({ ...row, id: "wrong" })).toThrow();
  await expect(clientForHost(a.hostId)).resolves.toHaveProperty("inspect");
  await expect(clientForHost("unknown")).rejects.toMatchObject({ type: "failed_precondition" });
  await expect(transferAddress(a.hostId)).resolves.toBe("host.test");
  vi.stubEnv("HARNESS_CLOUD_TRANSFER_ADDRESS", " 192.0.2.1 ");
  await expect(transferAddress("local")).resolves.toBe("192.0.2.1");
  await expect(addHost(owner.id, input)).resolves.toEqual(a);
  await finish((await prepareHost(owner.id, { ...request, requestId: "duplicate" })).operationId, OperationState.FAILED);
  expect(bootstrap).toHaveBeenCalledTimes(1);
});

it("rechecks hardware before binding and respects an explicitly disabled host", async () => {
  const input = await prepare();
  inspect.mockResolvedValue({ ...report, ramGib: 4 });
  await expect(addHost(owner.id, { ...input, limits: create(ResourcesSchema, { vcpu: 2, ramGib: 8, diskGib: 20 }) })).rejects.toMatchObject({ type: "invalid_request" });
  await addHost(owner.id, { ...input, enabled: false });
  expect((await hostsFor()).hosts).toMatchObject([{ enabled: false, limits: { ramGib: 4 } }]);
});

it("requires a fresh pinned login after expiration and reuses only the original installation", async () => {
  const input = await prepare();
  await getDb().update(registrations).set({ expiresAt: new Date(0) }).where(eq(registrations.id, input.registrationId));
  await expect(addHost(owner.id, input)).rejects.toMatchObject({ type: "conflict" });
  const other = await prepareHost(owner.id, { ...request, requestId: "wrong", confirmedFingerprintSha256: "wrong" });
  await finish(other.operationId, OperationState.FAILED);
  const refreshed = await prepare({ ...request, requestId: "fresh" });
  expect(refreshed.registrationId).not.toBe(input.registrationId);
  expect(bootstrap).toHaveBeenCalledTimes(1);
});

it("sanitizes bootstrap failures and releases incomplete address reservations", async () => {
  bootstrap.mockRejectedValueOnce(new Error(request.password));
  const { operationId } = await prepareHost(owner.id, request);
  const failure = await finish(operationId, OperationState.FAILED);
  expect(failure.failure?.code).toBe("bootstrap_failed");
  expect(JSON.stringify(failure)).not.toContain(request.password);
  expect(end).toHaveBeenCalledOnce();
  await prepare({ ...request, requestId: "fresh" });
});

it("fails interrupted preparation without replaying SSH or touching unrelated operations", async () => {
  const db = getDb();
  const op = { id: "prep", actorId: owner.id, requestId: "r", fingerprint: "", kind: "prepare", instanceId: "", hostId: "", state: "running", failure: "" };
  await db.insert(operations).values([op, { ...op, id: "other", requestId: "o", kind: "update" }]);
  await db.insert(registrations).values({ id: "stale", address: "host.test", actorId: owner.id, operationId: op.id, credentials: "", expiresAt: new Date() });
  await recoverRegistrations();
  expect((await operationFor(owner, op.id)).failure?.code).toBe("prepare_interrupted");
  expect((await operationFor(owner, "other")).state).toBe(OperationState.RUNNING);
  expect(await db.select().from(registrations)).toHaveLength(0);
  expect(connectPinned).not.toHaveBeenCalled();
});

it("retries an installed but initially unreachable service without a second installation", async () => {
  inspect.mockRejectedValue(new Error("secret-key"));
  const { operationId } = await prepareHost(owner.id, request);
  const failure = await finish(operationId, OperationState.FAILED);
  expect(failure.failure?.code).toBe("host_unavailable");
  expect(failure.preparedHost).toBeUndefined();
  inspect.mockResolvedValue(report);
  await prepare({ ...request, requestId: "retry" });
  expect(bootstrap).toHaveBeenCalledTimes(1);
});

it("recovers keys persisted before install and retries a missing service after fresh SSH", async () => {
  bootstrap.mockImplementationOnce(async (_client, _address, persist) => {
    await persist({ origin: "https://host.test", cert: "cert", key: "secret-key", ca: "ca" });
    await recoverRegistrations();
    throw new Error("interrupted before install");
  });
  const { operationId } = await prepareHost(owner.id, request);
  expect((await finish(operationId, OperationState.FAILED)).failure?.code).toBe("prepare_interrupted");
  const [saved] = await getDb().select().from(registrations);
  if (!saved) throw new Error("Missing recovery credentials");
  expect(openRegistration(saved).key).toBe("secret-key");
  const input = create(AddHostRequestSchema, { requestId: "add", name: "External", registrationId: saved.id });
  await expect(addHost(owner.id, input)).rejects.toMatchObject({ type: "conflict" });
  inspect.mockRejectedValueOnce(new Error("not installed"));
  await prepare({ ...request, requestId: "retry" });
  expect(bootstrap).toHaveBeenCalledTimes(2);
});

it("installs only on the verified built-in server and never issues an external registration", async () => {
  await getDb().insert(hosts).values({
    id: "local", name: "Harness", revision: "first", engineId: "gvisor", online: false, enabled: true,
    vcpu: 0, ramGib: 0, diskGib: 0, hardwareVcpu: 0, hardwareRamGib: 0, hardwareDiskGib: 0,
  });
  expect((await hostsFor()).hosts[0]?.canInstall).toBe(true);
  const input = { ...request, localRevision: "first" };
  verifyLocalServer.mockRejectedValueOnce(new Error("Different kernel"));
  const wrong = await prepareHost(owner.id, { ...input, requestId: "wrong" });
  expect((await finish(wrong.operationId, OperationState.FAILED)).failure?.code).toBe("wrong_server");
  const stale = await prepareHost(owner.id, { ...input, requestId: "stale", localRevision: "old" });
  await finish(stale.operationId, OperationState.FAILED);
  expect(bootstrap).not.toHaveBeenCalled();
  const result = await prepareHost(owner.id, input);
  expect((await finish(result.operationId)).preparedHost).toBeUndefined();
  expect((await hostsFor()).hosts).toMatchObject([{
    id: "local", name: "Harness", address: "", online: true, canInstall: false,
    limits: { vcpu: 4, ramGib: 8, diskGib: 90 },
  }]);
  expect((await getDb().select().from(registrations))[0]?.hostId).toBe("local");
  await expect(prepareHost(owner.id, input)).resolves.toEqual(result);
  await expect(prepareHost(owner.id, request)).rejects.toMatchObject({ type: "conflict" });
  await getDb().update(hosts).set({ online: false });
  expect((await hostsFor()).hosts[0]?.canInstall).toBe(false);
  expect(bootstrap).toHaveBeenCalledOnce();
});

it.each(["local", "external"])("uninstalls an empty %s host only after name and SSH confirmation", async kind => {
  const db = getDb();
  if (kind === "local") {
    await db.insert(hosts).values({
      id: "local", name: "Harness", revision: "first", engineId: "gvisor", online: false, enabled: true,
      vcpu: 0, ramGib: 0, diskGib: 0, hardwareVcpu: 0, hardwareRamGib: 0, hardwareDiskGib: 0,
    });
    await finish((await prepareHost(owner.id, { ...request, localRevision: "first" })).operationId);
  } else {
    await addHost(owner.id, await prepare());
  }
  const host = (await hostsFor()).hosts[0]!;
  expect(host.canRemove).toBe(true);
  const input = create(RemoveHostRequestSchema, {
    hostId: host.id, revision: host.revision, confirmedName: host.name, requestId: "remove",
    username: "root", password: "secret-remove", inspectionId: "new", confirmedFingerprintSha256: "pin",
  });
  await expect(removeHost(owner.id, { ...input, confirmedName: "wrong" })).rejects.toMatchObject({ type: "conflict" });
  await expect(removeHost(owner.id, { ...input, revision: "stale" })).rejects.toMatchObject({ type: "conflict" });
  await expect(removeHost(owner.id, { ...input, confirmedFingerprintSha256: "wrong" })).rejects.toMatchObject({ type: "failed_precondition" });
  await db.insert(schema.cloudInstance).values({
    id: "instance", hostId: host.id, name: "machine", revision: "rev", imageId: "debian", operationId: "op",
    state: "failed", vcpu: 1, ramGib: 1, diskGib: 1, userIds: [], groupIds: [], softwareIds: [],
  });
  expect((await hostsFor()).hosts[0]?.canRemove).toBe(false);
  await expect(removeHost(owner.id, input)).rejects.toMatchObject({ type: "conflict" });
  expect(uninstall).not.toHaveBeenCalled();
  await db.delete(schema.cloudInstance);
  uninstall.mockRejectedValueOnce(new Error("secret-remove"));
  const failed = await removeHost(owner.id, { ...input, requestId: "failed" });
  await finish(failed.operationId, OperationState.FAILED);
  expect(await db.select().from(registrations)).toHaveLength(1);
  const gate = Promise.withResolvers<void>();
  uninstall.mockReturnValueOnce(gate.promise);
  const result = await removeHost(owner.id, input);
  expect((await hostsFor()).hosts[0]?.canRemove).toBe(false);
  await expect(removeHost(owner.id, { ...input, requestId: "concurrent" })).rejects.toMatchObject({ type: "conflict" });
  gate.resolve();
  await finish(result.operationId);
  expect(uninstall).toHaveBeenLastCalledWith(expect.anything(), "ca");
  await expect(removeHost(owner.id, input)).resolves.toEqual(result);
  expect(uninstall).toHaveBeenCalledTimes(2);
  expect(await db.select().from(registrations)).toHaveLength(0);
  expect(JSON.stringify(await db.select().from(operations))).not.toContain("secret-remove");
  const view = await hostsFor();
  if (kind === "local") expect(view.hosts).toMatchObject([{ id: "local", online: false, canInstall: true, canRemove: false }]);
  else expect(view.hosts).toEqual([]);
});
