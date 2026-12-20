import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Code, ConnectError } from "@connectrpc/connect";
import { connectNodeAdapter } from "@connectrpc/connect-node";
import { expect, it, vi } from "vitest";
import { connectLocalHost } from "../src/cloud/host.ts";
import { reconcile } from "../src/cloud/reconcile.ts";
import { closeDb, ensureDb } from "../src/db/index.ts";
import { resetConfig } from "../src/env.ts";
import { OperationState } from "../src/gen/harness/cloud/v1/cloud_pb.ts";
import { HostService } from "../src/gen/harness/cloudhost/v1/host_pb.ts";
import { deviceLogin, startTestServer } from "./helpers/server.ts";

it("reserves once across concurrent requests and recovers from the persisted database", async () => {
  const dir = mkdtempSync(join(tmpdir(), "recovery-"));
  const socket = process.env.HARNESS_TEST_CLOUD_SOCKET || join(dir, "s");
  let running = false;
  let offline = true;
  const mock = createServer(connectNodeAdapter({
    routes(router) {
      router.service(HostService, {
        inspect: async () => ({ engineId: "gvisor", vcpu: 8, ramGib: 8, diskFreeGib: 90, imageIds: ["debian-12"] }),
        ensure: async () => {
          if (offline) throw new ConnectError("disconnected", Code.Unavailable);
          running = true;
          return {};
        },
        status: async () => ({ running, vcpu: 1, ramGib: 1, diskGib: 2 }),
        stop: async () => { running = false; return {}; },
        delete: async () => { running = false; return {}; },
      });
    },
  }));
  if (!process.env.HARNESS_TEST_CLOUD_SOCKET) await once(mock.listen(socket), "listening");
  vi.stubEnv("HARNESS_CLOUD_HOST_SOCKET", socket);
  const server = await startTestServer({ DATABASE_URL: "", HARNESS_DATA_DIR: dir });
  const host = connectLocalHost(socket);
  const cloud = server.as((await deviceLogin(server)).accessToken).cloud;
  const limits = { vcpu: 1, ramGib: 1, diskGib: 2 };
  const request = { requestId: randomUUID(), imageId: "debian-12", name: "recover", limits };
  let instanceId = "";
  try {
    for await (const view of cloud.watchHosts({}, { timeoutMs: 5000 })) {
      const local = view.hosts[0]!;
      await cloud.updateHost({ hostId: local.id, requestId: randomUUID(), revision: local.revision, limits });
      break;
    }
    const [created, duplicate] = await Promise.all([cloud.createInstance(request), cloud.createInstance(request)]);
    instanceId = created.instanceId;
    expect(duplicate).toEqual(created);
    await expect(cloud.createInstance({ ...request, name: "excess", requestId: randomUUID() })).rejects.toMatchObject({ code: Code.ResourceExhausted });
    await reconcile();
    if (process.env.HARNESS_TEST_CLOUD_SOCKET) {
      expect((await host.status({ instanceId })).running).toBe(true);
      for await (const event of cloud.watchInstanceMetrics({ instanceId }, { timeoutMs: 20_000 })) {
        if (!event.samples.length) continue;
        const usage = event.samples[0]!;
        expect(usage.ramBytes).toBeGreaterThan(0n);
        expect(usage.diskBytes).toBeGreaterThan(0n);
        expect(usage.cpuCores).toBeGreaterThanOrEqual(0);
        break;
      }
      for await (const view of cloud.watchHosts({}, { timeoutMs: 5000 })) {
        const local = view.hosts[0]!;
        await cloud.updateHost({ hostId: local.id, requestId: randomUUID(), revision: local.revision, limits: { ...limits, vcpu: 2, ramGib: 2 } });
        break;
      }
      for (const target of [2, 1]) {
        for await (const view of cloud.watchInstances({}, { timeoutMs: 5000 })) {
          const revision = view.instances[0]!.revision;
          await cloud.updateInstance({ instanceId, revision, requestId: randomUUID(),
            changes: { limits: { ...limits, vcpu: target, ramGib: target } } });
          break;
        }
        await reconcile();
        expect(await host.status({ instanceId })).toMatchObject({ running: true, vcpu: target, ramGib: target });
      }
      for await (const view of cloud.watchHosts({}, { timeoutMs: 5000 })) {
        const local = view.hosts[0]!;
        await cloud.updateHost({ hostId: local.id, requestId: randomUUID(), revision: local.revision, limits });
        break;
      }
      await host.stop({ instanceId });
    }
    offline = false;
    await closeDb();
    await ensureDb();
    await reconcile(true);
    expect((await host.status({ instanceId })).running).toBe(true);
    expect(await cloud.createInstance(request)).toEqual(created);
    expect((await cloud.getInstanceLimits({})).fits).toBe(false);
    for await (const event of cloud.watchOperation({ operationId: created.operationId }, { timeoutMs: 5000 })) {
      expect(event.state).toBe(OperationState.SUCCEEDED);
      break;
    }
    for await (const view of cloud.watchInstances({}, { timeoutMs: 5000 })) {
      const item = view.instances[0]!;
      expect(item.limits).toMatchObject(limits);
      await cloud.deleteInstance({ instanceId, revision: item.revision, requestId: randomUUID() });
      break;
    }
    await reconcile();
    expect((await cloud.getInstanceLimits({})).maximum).toMatchObject(limits);
  } finally {
    await reconcile();
    if (instanceId) await host.delete({ instanceId });
    await server.close();
    mock.close();
    mock.closeAllConnections();
    resetConfig();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
}, 120_000);
