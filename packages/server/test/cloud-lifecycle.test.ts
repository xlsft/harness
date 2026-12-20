import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Code } from "@connectrpc/connect";
import { connectNodeAdapter } from "@connectrpc/connect-node";
import { expect, it, vi } from "vitest";
import { InstanceState, OperationState } from "../src/gen/harness/cloud/v1/cloud_pb.ts";
import { HostService, type EnsureRequest } from "../src/gen/harness/cloudhost/v1/host_pb.ts";
import { deviceLogin, startTestServer } from "./helpers/server.ts";

async function snapshot<T>(stream: AsyncIterable<T>) {
  for await (const value of stream) return value;
  throw new Error("Cloud stream closed without a snapshot");
}

it("provisions, resizes and deletes a persistent local instance through the private host socket", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cloud-"));
  const socket = join(dir, "s");
  const capacity = { vcpu: 8, ramGib: 16, diskGib: 90 };
  const imageId = "debian-12";
  let physicalCpu = 8;
  const ensured: EnsureRequest[] = [];
  const deleted: string[] = [];
  const host = createServer(connectNodeAdapter({
    routes(router) {
      router.service(HostService, {
        inspect: async () => ({
          engineId: "gvisor", supportsInternetPolicy: true, vcpu: physicalCpu, ramGib: 16, diskFreeGib: 100, diskCapacityGib: 100, imageIds: [imageId, "debian-13"],
        }),
        ensure: async (req) => {
          ensured.push(req);
          return {};
        },
        reinstall: async ({ target }) => {
          if (!target) throw new Error("Missing reinstall spec");
          ensured.push(target);
          return {};
        },
        status: async ({ instanceId }) => {
          const spec = ensured.findLast((item) => item.instanceId === instanceId);
          if (!spec || deleted.includes(instanceId)) return { running: false };
          return { running: true, allowInternet: spec.allowInternet, vcpu: spec.vcpu, ramGib: spec.ramGib, diskGib: spec.diskGib };
        },
        delete: async ({ instanceId }) => {
          deleted.push(instanceId);
          return {};
        },
      });
    },
  }));
  vi.stubEnv("HARNESS_CLOUD_HOST_SOCKET", socket);
  try {
    await once(host.listen(socket), "listening");
    const server = await startTestServer();
    try {
      const admin = server.as((await deviceLogin(server)).accessToken);
      const cloud = admin.cloud;
      const email = "member@test.local";
      const password = "member-password-1";
      const member = (await admin.admin.createUser({ name: "Member", email, password })).user!;
      const group = (await admin.directory.createGroup({ name: "Operators" })).group!;
      const viewer = server.as((await deviceLogin(server, email, password)).accessToken).cloud;
      const options = { timeoutMs: 5_000 };
      async function completed(operationId: string) {
        expect(operationId).toBeTruthy();
        for await (const event of cloud.watchOperation({ operationId }, options)) {
          expect(event.operationId).toBe(operationId);
          expect(event.failure).toBeUndefined();
          if (event.state === OperationState.SUCCEEDED) return;
          expect([OperationState.PENDING, OperationState.RUNNING]).toContain(event.state);
        }
        throw new Error("Operation ended without a result");
      }

      const limits = { vcpu: 2, ramGib: 4, diskGib: 32 };
      expect(await cloud.getInstanceLimits({ requested: limits }, options)).toMatchObject({ fits: true, maximum: capacity });
      expect((await snapshot(cloud.watchHosts({}, options))).hosts).toMatchObject([
        { id: "local", thisServer: true, engineId: "gvisor", enabled: true, online: true, limits: capacity },
      ]);

      const request = { requestId: randomUUID(), name: "dev-api", imageId, limits, allowInternet: false, softwareIds: ["cli"], access: { groupIds: [group.id] } };
      const created = await cloud.createInstance(request, options);
      const { instanceId } = created;
      expect(instanceId).toBeTruthy();
      expect(await cloud.createInstance(request, options)).toEqual(created);
      await expect(cloud.createInstance({ ...request, name: "different" }, options)).rejects.toMatchObject({ code: Code.Aborted });
      await completed(created.operationId);
      expect(ensured).toMatchObject([{ instanceId, imageId, ...limits, allowInternet: false, softwareIds: ["cli"] }]);
      expect((await snapshot(cloud.watchHosts({}, options))).hosts[0]?.allocated).toMatchObject(limits);
      const initial = (await snapshot(cloud.watchInstances({}, options))).instances;
      expect(initial).toMatchObject([{ id: instanceId, hostId: "local", engineId: "gvisor", state: InstanceState.RUNNING, limits }]);
      expect(initial[0]!.canUse).toBe(false);
      expect(initial[0]!.access?.groupIds).toEqual([group.id]);
      expect((await snapshot(viewer.watchInstances({}, options))).instances).toEqual([]);
      await admin.directory.setGroupMembers({ id: group.id, userIds: [member.id] });
      const assigned = (await snapshot(viewer.watchInstances({}, options))).instances[0]!;
      expect(assigned).toMatchObject({ id: instanceId, canUse: true, canEdit: false, canDelete: false });
      expect(assigned.access).toBeUndefined();
      expect(assigned.allowInternet).toBe(false);
      await expect(viewer.updateInstance({
        requestId: randomUUID(), instanceId, revision: assigned.revision, changes: { allowInternet: true },
      }, options)).rejects.toMatchObject({ code: Code.PermissionDenied });
      await admin.directory.setGroupMembers({ id: group.id, userIds: [] });
      expect((await snapshot(viewer.watchInstances({}, options))).instances).toEqual([]);
      const revision = initial[0]!.revision;
      expect(revision).toBeTruthy();

      for (const allowInternet of [undefined, true]) {
        await expect(cloud.updateInstance({
          requestId: randomUUID(), instanceId, revision, changes: { addSoftwareIds: ["python"], allowInternet },
        }, options)).rejects.toMatchObject({ code: Code.FailedPrecondition });
      }
      expect(ensured).toHaveLength(1);
      const installed = (await snapshot(cloud.watchInstances({}, options))).instances[0]!;
      expect(installed.installedSoftwareIds).toEqual(["cli"]);
      const review = await cloud.planReinstall({ instanceId, revision: installed.revision, imageId: "debian-13", changes: { addSoftwareIds: ["python"] } }, options);
      expect(review.softwareIds.sort()).toEqual(["cli", "python"]);
      const consent = { requestId: randomUUID(), confirmation: { case: "eraseAndReinstallPlanId" as const, value: review.plan!.id } };
      await expect(viewer.confirmPlan(consent, options)).rejects.toMatchObject({ code: Code.PermissionDenied });
      await completed((await cloud.confirmPlan(consent, options)).operationId);
      expect(ensured.at(-1)).toMatchObject({ imageId: "debian-13", allowInternet: false });
      const replaced = (await snapshot(cloud.watchInstances({}, options))).instances[0]!;
      expect(replaced.imageId).toBe("debian-13");
      expect(replaced.allowInternet).toBe(false);
      expect(replaced.installedSoftwareIds.sort()).toEqual(["cli", "python"]);
      const larger = { ...limits, diskGib: 48 };
      expect(await cloud.getInstanceLimits({ instanceId, requested: larger }, options)).toMatchObject({
        fits: true, minimum: { diskGib: limits.diskGib }, maximum: capacity,
      });
      const changed = await cloud.updateInstance({ requestId: randomUUID(), instanceId, revision: replaced.revision, changes: { limits: larger, access: { userIds: [member.id] } } }, options);
      await completed(changed.operationId);
      expect(ensured.at(-1)).toMatchObject({ instanceId, imageId: "debian-13", ...larger, softwareIds: [], allowInternet: false });
      const updated = (await snapshot(cloud.watchInstances({}, options))).instances[0]!;
      expect(updated).toMatchObject({ id: instanceId, state: InstanceState.RUNNING, limits: larger });
      expect(updated.revision).not.toBe(revision);
      expect((await snapshot(viewer.watchInstances({}, options))).instances[0]?.canUse).toBe(true);
      expect(updated.access?.groupIds).toEqual([]);
      await expect(cloud.deleteInstance({ requestId: randomUUID(), instanceId, revision }, options)).rejects.toMatchObject({ code: Code.Aborted });
      expect(deleted).toEqual([]);
      physicalCpu = 1;
      const reduced = (await snapshot(cloud.watchHosts({}, options))).hosts[0]!;
      expect(reduced).toMatchObject({ overCapacity: true, limits: { vcpu: 1 }, allocated: larger });
      expect((await cloud.getInstanceLimits({}, options)).fits).toBe(false);
      expect((await snapshot(cloud.watchInstances({}, options))).instances[0]!.limits).toMatchObject(larger);
      physicalCpu = 8;
      const recovered = (await snapshot(cloud.watchHosts({}, options))).hosts[0]!;
      expect(recovered.limits!.vcpu).toBe(1);
      await completed((await cloud.updateHost({ requestId: randomUUID(), hostId: recovered.id, revision: recovered.revision, limits: capacity }, options)).operationId);

      const removed = await cloud.deleteInstance({ requestId: randomUUID(), instanceId, revision: updated.revision }, options);
      await completed(removed.operationId);
      expect(deleted).toEqual([instanceId]);
      expect((await snapshot(cloud.watchInstances({}, options))).instances).toEqual([]);
      expect((await cloud.getInstanceLimits({}, options)).maximum).toMatchObject(capacity);
    } finally {
      await server.close();
    }
  } finally {
    host.close();
    host.closeAllConnections();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
}, 45_000);
