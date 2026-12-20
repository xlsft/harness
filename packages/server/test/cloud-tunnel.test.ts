import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http2";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Code, ConnectError } from "@connectrpc/connect";
import { connectNodeAdapter } from "@connectrpc/connect-node";
import { eq } from "drizzle-orm";
import { H3Event } from "h3";
import { expect, it, vi } from "vitest";
import { clientForHost } from "../src/cloud/host.ts";
import { openTunnel } from "../src/cloud/tunnel.ts";
import { getDb, schema } from "../src/db/index.ts";
import { HostService, type PreviewRequest, type SSHRequest } from "../src/gen/harness/cloudhost/v1/host_pb.ts";
import handler from "../src/http/routes/cloud-tunnel.ts";
import { ADMIN, deviceLogin, startTestServer } from "./helpers/server.ts";

vi.mock(import("../src/cloud/host.ts"), async original => ({
  ...await original(), clientForHost: vi.fn(),
}));

it("scopes session bindings, guest SSH and browser streams to the active user and assignment", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tunnel-"));
  const socket = join(dir, "s");
  const hostKey = Buffer.concat([Buffer.from("0000000b7373682d6564323535313900000020", "hex"), Buffer.alloc(32, 1)]);
  const seen: (SSHRequest | PreviewRequest)[] = [];
  const host = createServer(connectNodeAdapter({
    routes(router) {
      router.service(HostService, {
        async *preview(messages) {
          for await (const frame of messages) {
            seen.push(frame);
            yield { data: frame.data };
          }
        },
        async *sSH(messages) {
          for await (const frame of messages) {
            seen.push(frame);
            yield frame.instanceId ? { hostKey } : { data: frame.data };
          }
        },
      });
    },
  }));
  const inspect = vi.fn(async () => ({ engineId: "gvisor", imageIds: ["debian-13"], supportsPreview: true, supportsSsh: true, unavailableReasons: [] }));
  const ensureUser = vi.fn(async () => ({}));
  vi.mocked(clientForHost).mockResolvedValue({ inspect, ensureUser } as unknown as Awaited<ReturnType<typeof clientForHost>>);
  await once(host.listen(socket), "listening");
  const server = await startTestServer({ HARNESS_CLOUD_HOST_SOCKET: socket });
  try {
    const db = getDb();
    const { accessToken } = await deviceLogin(server);
    const admin = server.as(accessToken);
    const [owner] = await db.select().from(schema.user).where(eq(schema.user.email, ADMIN.email));
    const userId = owner!.id;
    const login = owner!.safeLinuxName;
    const sessionId = "browser";
    const instanceId = "ins_test";
    const route = { kind: "preview" as const, name: "dev-api", sessionId, port: 5173 };
    const guest = {
      id: instanceId, hostId: "local", revision: "r1", name: "Dev-API", vcpu: 1, ramGib: 1, diskGib: 8,
      imageId: "debian-13", softwareIds: [], groupIds: [], userIds: [] as string[], operationId: "op", state: "running",
    };
    await db.insert(schema.cloudInstance).values(guest);
    await expect(admin.cloud.bindSession({ sessionId, instanceId })).rejects.toMatchObject({ code: Code.PermissionDenied });
    await expect(openTunnel(accessToken, { kind: "ssh", instanceId })).rejects.toMatchObject({ type: "permission" });
    expect(ensureUser).not.toHaveBeenCalled();
    const group = (await admin.directory.createGroup({ name: "dev" })).group!;
    await admin.directory.setGroupMembers({ id: group.id, userIds: [userId] });
    await db.update(schema.cloudInstance).set({ groupIds: [group.id] }).where(eq(schema.cloudInstance.id, instanceId));
    expect((await admin.cloud.getSessionBinding({ sessionId })).instanceId).toBeUndefined();
    await expect(openTunnel(accessToken, route)).rejects.toMatchObject({ type: "permission" });
    inspect.mockResolvedValueOnce({ ...await inspect(), supportsPreview: false });
    await expect(admin.cloud.bindSession({ sessionId, instanceId })).rejects.toMatchObject({ code: Code.FailedPrecondition });
    expect(await admin.cloud.bindSession({ sessionId, instanceId })).toMatchObject({ instanceId, name: route.name });
    expect(ensureUser).toHaveBeenCalledWith({ instanceId, userId, login }, expect.anything());
    expect(await admin.cloud.getSessionBinding({ sessionId })).toMatchObject({ instanceId, name: route.name });
    await expect(admin.cloud.bindSession({ sessionId, instanceId: "other" })).rejects.toMatchObject({ code: Code.Aborted });
    await expect(openTunnel(accessToken, { ...route, name: "other" })).rejects.toMatchObject({ type: "permission" });
    await expect(openTunnel(accessToken, { ...route, port: 65536 })).rejects.toMatchObject({ type: "invalid_request" });
    await expect(openTunnel("other", route)).rejects.toMatchObject({ type: "authentication" });
    const preview = await openTunnel(accessToken, route);
    expect(seen[0]).toMatchObject({ instanceId, userId, login, port: 5173 });
    const payload = new Uint8Array(65536).fill(255);
    const bytes = preview.read();
    preview.write(payload);
    expect(Buffer.from((await bytes.next()).value! as Uint8Array).equals(payload)).toBe(true);
    expect(seen.at(-1)).toMatchObject({ instanceId: "", userId: "", login: "" });
    const ssh = await openTunnel(accessToken, { kind: "ssh", instanceId });
    expect(ssh.hostKey).toBe("ssh-ed25519 " + hostKey.toString("base64"));
    ssh.write(new Uint8Array(65537));
    expect(ssh.signal.aborted).toBe(true);
    const request = new Request("http://localhost/api/cloud/ssh?instanceId=ins_test");
    const response = await handler(new H3Event(request));
    expect(response.status).toBe(426);
    const hooks = response.crossws;
    if (!hooks?.upgrade || !hooks.open) throw new Error("Missing tunnel hooks");
    expect(await hooks.upgrade(request)).toMatchObject({ status: 401 });
    request.headers.set("authorization", "Bearer " + accessToken);
    inspect.mockRejectedValueOnce(new ConnectError("slow host", Code.DeadlineExceeded));
    expect(await hooks.upgrade(request)).toMatchObject({ status: 504 });
    expect(inspect).toHaveBeenLastCalledWith({}, expect.objectContaining({ timeoutMs: 10_000 }));
    ensureUser.mockRejectedValueOnce(new ConnectError("stopped", Code.FailedPrecondition));
    expect(await hooks.upgrade(request)).toMatchObject({ status: 412 });
    ensureUser.mockRejectedValueOnce(new ConnectError("slow setup", Code.DeadlineExceeded));
    expect(await hooks.upgrade(request)).toMatchObject({ status: 504 });
    const upgraded = await hooks.upgrade(request);
    expect(upgraded).toMatchObject({ headers: {
      "X-Harness-SSH-User": "harness",
      "X-Harness-SSH-Host-Key": ssh.hostKey,
    } });
    const peer = { close: vi.fn(), send: vi.fn(), bufferedAmount: 0 } as unknown as Parameters<typeof hooks.open>[0];
    const connected = hooks.open(peer);
    await admin.directory.setGroupMembers({ id: group.id, userIds: [] });
    await expect(admin.cloud.getSessionBinding({ sessionId })).rejects.toMatchObject({ code: Code.PermissionDenied });
    await vi.waitFor(() => {
      expect(preview.signal.aborted).toBe(true);
      expect(peer.close).toHaveBeenCalled();
    }, { timeout: 5000 });
    await connected;
  } finally {
    await server.close();
    host.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 45_000);
