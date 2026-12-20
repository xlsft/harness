import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MessageInitShape } from "@bufbuild/protobuf";
import { Code, ConnectError } from "@connectrpc/connect";
import { connectNodeAdapter } from "@connectrpc/connect-node";
import { expect, it, vi } from "vitest";
import { reconcile } from "../src/cloud/reconcile.ts";
import { closeDb, ensureDb } from "../src/db/index.ts";
import { resetConfig } from "../src/env.ts";
import { InstanceState, OperationState, type InstanceChangesSchema } from "../src/gen/harness/cloud/v1/cloud_pb.ts";
import { HostService, type EnsureRequest } from "../src/gen/harness/cloudhost/v1/host_pb.ts";
import { deviceLogin, startTestServer } from "./helpers/server.ts";

async function first<T>(stream: AsyncIterable<T>) {
  for await (const event of stream) return event;
  throw new Error("Missing cloud snapshot");
}

it("preserves reservations and assignments across unsafe and interrupted live resizes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "live-"));
  const socket = join(dir, "s");
  const imageId = "debian-12";
  let current: EnsureRequest | undefined;
  let interrupted = false;
  let supportsInternetPolicy = false;
  const stop = vi.fn(async () => ({}));
  const host = createServer(connectNodeAdapter({
    routes(router) {
      router.service(HostService, {
        inspect: async () => ({ engineId: "gvisor", supportsInternetPolicy, vcpu: 4, ramGib: 8, diskFreeGib: 100, imageIds: [imageId] }),
        status: async () => ({ running: true, allowInternet: current?.allowInternet, vcpu: current?.vcpu, ramGib: current?.ramGib, diskGib: current?.diskGib }),
        ensure: async (req) => {
          if (req.ramGib === 1) throw new ConnectError("memory in use", Code.FailedPrecondition);
          if (interrupted) throw new ConnectError("interrupted", Code.Unavailable);
          current = req;
          return {};
        },
        stop,
      });
    },
  }));
  await once(host.listen(socket), "listening");
  vi.stubEnv("HARNESS_CLOUD_HOST_SOCKET", socket);
  const server = await startTestServer({ DATABASE_URL: "", HARNESS_DATA_DIR: dir });
  try {
    const admin = server.as((await deviceLogin(server)).accessToken);
    const cloud = admin.cloud;
    const group = (await admin.directory.createGroup({ name: "Team" })).group!;
    const access = { groupIds: [group.id] };
    const limits = { vcpu: 2, ramGib: 8, diskGib: 16 };
    const { instanceId } = await cloud.createInstance({ requestId: randomUUID(), imageId, name: "original", limits, access });
    await reconcile();
    const options = { timeoutMs: 5000 };
    const instance = async () => (await first(cloud.watchInstances({}, options))).instances[0]!;
    expect(current?.allowInternet).toBe(true);
    expect((await instance()).allowInternet).toBe(true);
    const revision = (await instance()).revision;
    await expect(cloud.createInstance({
      imageId, limits, requestId: randomUUID(), name: "offline", allowInternet: false,
    })).rejects.toMatchObject({ code: Code.FailedPrecondition });
    await expect(cloud.updateInstance({
      instanceId, revision, requestId: randomUUID(), changes: { allowInternet: false },
    })).rejects.toMatchObject({ code: Code.FailedPrecondition });
    supportsInternetPolicy = true;
    const rejected = await cloud.updateInstance({
      instanceId, requestId: randomUUID(), revision,
      changes: { name: "discard", allowInternet: false, limits: { vcpu: 4, ramGib: 1, diskGib: 32 }, access: {} },
    });
    await reconcile();
    expect(await first(cloud.watchOperation({ operationId: rejected.operationId }, options))).toMatchObject({
      state: OperationState.FAILED, failure: { code: "live_limits_rejected" },
    });
    const restored = await instance();
    expect(restored).toMatchObject({ state: InstanceState.RUNNING, name: "original", allowInternet: true, access, limits });
    const target = { vcpu: 3, ramGib: 4, diskGib: 32 };
    interrupted = true;
    const edit = await cloud.updateInstance({
      instanceId, revision: restored.revision, requestId: randomUUID(),
      changes: { name: "changed", allowInternet: false, limits: target, access: {} },
    });
    await reconcile();
    expect(await instance()).toMatchObject({ state: InstanceState.UPDATING, name: "original", access });
    expect((await first(cloud.watchHosts({}, options))).hosts[0]?.allocated).toMatchObject({ ...target, ramGib: 8 });
    await expect(cloud.createInstance({
      requestId: randomUUID(), imageId, name: "excess", limits: { vcpu: 1, ramGib: 1, diskGib: 2 },
    })).rejects.toMatchObject({ code: Code.ResourceExhausted });
    await reconcile();
    await closeDb();
    await ensureDb();
    interrupted = false;
    await reconcile(true);
    expect(current).toMatchObject(target);
    expect((await first(cloud.watchOperation({ operationId: edit.operationId }, options))).state).toBe(OperationState.SUCCEEDED);
    expect(await instance()).toMatchObject({ name: "changed", allowInternet: false, limits: target, access: { groupIds: [] }, state: InstanceState.RUNNING });
    expect(current?.allowInternet).toBe(false);
    current!.allowInternet = true;
    await reconcile(true);
    expect(current?.allowInternet).toBe(false);
    const update = async (changes: MessageInitShape<typeof InstanceChangesSchema>) => {
      await cloud.updateInstance({ instanceId, revision: (await instance()).revision, requestId: randomUUID(), changes });
      await reconcile();
    };
    await update({ allowInternet: true });
    expect(current?.allowInternet).toBe(true);
    await expect(update({ allowInternet: false, addSoftwareIds: ["cli"] })).rejects.toMatchObject({ code: Code.FailedPrecondition });
    await update({ addSoftwareIds: ["cli"] });
    expect(current?.softwareIds).toEqual(["cli"]);
    await update({ allowInternet: false });
    expect(current?.allowInternet).toBe(false);
    expect(stop).not.toHaveBeenCalled();
  } finally {
    await reconcile();
    await server.close();
    host.close();
    host.closeAllConnections();
    resetConfig();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
}, 45_000);
