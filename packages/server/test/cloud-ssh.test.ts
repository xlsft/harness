import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { create } from "@bufbuild/protobuf";
import { eq } from "drizzle-orm";
import { Server, utils } from "ssh2";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { connectPinned, inspectHostKey, verifyLocalServer } from "../src/cloud/ssh.ts";
import { closeDb, getDb, schema } from "../src/db/index.ts";
import { resetConfig } from "../src/env.ts";
import { InspectHostKeyRequestSchema, PrepareHostRequestSchema } from "../src/gen/harness/cloud/v1/cloud_pb.ts";

const dir = mkdtempSync(join(tmpdir(), "cloud-ssh-"));
const actor = "manager";
const plans = schema.cloudPlan;

beforeAll(() => {
  vi.stubEnv("DATABASE_URL", "memory://");
  vi.stubEnv("HARNESS_DATA_DIR", dir);
  resetConfig();
});

afterAll(async () => {
  await closeDb();
  vi.unstubAllEnvs();
  resetConfig();
  rmSync(dir, { recursive: true, force: true });
});

async function start(port = 0) {
  const key = utils.generateKeyPairSync("ed25519");
  const attempts: string[] = [];
  const server = new Server({ hostKeys: [key.private] }, client => {
    client.on("error", () => client.end());
    client.on("ready", () => client.on("session", accept => {
      accept().on("exec", (open, reject, info) => {
        if (info.command !== "cat /proc/sys/kernel/random/boot_id") return reject();
        const stream = open();
        stream.write("test-boot-id\n");
        stream.exit(0);
        stream.end();
      });
    }));
    client.on("authentication", auth => {
      attempts.push(auth.method);
      if (auth.method === "password" && auth.username === "operator" && auth.password === "test-only") auth.accept();
      else auth.reject();
    });
  });
  await once(server.listen(port, "127.0.0.1"), "listening");
  const address = server.address() as AddressInfo;
  const request = create(InspectHostKeyRequestSchema, { address: address.address, port: address.port });
  const digest = createHash("sha256").update(Buffer.from(key.public.split(" ")[1]!, "base64")).digest("base64").replace(/=+$/, "");
  return { request, attempts, fingerprint: "SHA256:" + digest, close: () => new Promise<void>(resolve => server.close(() => resolve())) };
}

function confirm(pin: Awaited<ReturnType<typeof inspectHostKey>>) {
  return create(PrepareHostRequestSchema, {
    inspectionId: pin.inspectionId, confirmedFingerprintSha256: pin.fingerprintSha256, requestId: "setup",
    username: "operator", password: "test-only", engineId: "gvisor",
  });
}

it("inspects without authentication, binds the pin to one manager and consumes it once", async () => {
  const host = await start();
  try {
    const pin = await inspectHostKey(actor, host.request);
    expect(pin).toMatchObject({ algorithm: "ssh-ed25519", fingerprintSha256: host.fingerprint });
    const request = confirm(pin);
    const [record] = await getDb().select().from(plans).where(eq(plans.id, pin.inspectionId));
    expect(JSON.parse(record!.request)).toEqual({ address: "127.0.0.1", port: host.request.port });
    await expect(connectPinned("other", request)).rejects.toMatchObject({ type: "conflict" });
    await expect(connectPinned(actor, { ...request, confirmedFingerprintSha256: "wrong" })).rejects.toMatchObject({ type: "conflict" });
    expect(host.attempts).toEqual([]);
    const { client, address } = await connectPinned(actor, request);
    client.end();
    expect(address).toBe("127.0.0.1");
    await expect(connectPinned(actor, request)).rejects.toMatchObject({ type: "conflict" });
    expect(host.attempts).toEqual(["password"]);
  } finally {
    await host.close();
  }
});

it("refuses a replacement key at the same endpoint before any authentication", async () => {
  const host = await start();
  const pin = await inspectHostKey(actor, host.request).finally(host.close);
  const replacement = await start(host.request.port);
  try {
    await expect(connectPinned(actor, confirm(pin))).rejects.toMatchObject({ type: "failed_precondition" });
    expect(replacement.attempts).toEqual([]);
    await expect(connectPinned(actor, confirm(pin))).rejects.toMatchObject({ type: "conflict" });
  } finally {
    await replacement.close();
  }
});

it("rejects expired inspections and redacts authentication failures", async () => {
  const host = await start();
  try {
    const pin = await inspectHostKey(actor, host.request);
    await getDb().update(plans).set({ expiresAt: new Date(0) }).where(eq(plans.id, pin.inspectionId));
    await expect(connectPinned(actor, confirm(pin))).rejects.toMatchObject({ type: "conflict" });
    expect(host.attempts).toEqual([]);
    const request = confirm(await inspectHostKey(actor, host.request));
    request.password = "private-test-value";
    await expect(connectPinned(actor, request)).rejects.toThrow("SSH handshake or authentication failed");
    expect(await getDb().select().from(plans)).toEqual([]);
  } finally {
    await host.close();
  }
});

it("rejects embedded credentials and invalid ports before dialing", async () => {
  for (const input of [{ address: "user:password@host" }, { address: "host", port: 0 }, { address: "host", port: 65536 }]) {
    await expect(inspectHostKey(actor, create(InspectHostKeyRequestSchema, input))).rejects.toMatchObject({ type: "invalid_request" });
  }
});

it("compares the Linux boot ID over the pinned SSH connection", async () => {
  const host = await start();
  try {
    const { client } = await connectPinned(actor, confirm(await inspectHostKey(actor, host.request)));
    try {
      const fs = await import("node:fs/promises");
      const read = vi.spyOn(fs.default, "readFile");
      read.mockResolvedValueOnce("test-boot-id\n").mockResolvedValueOnce("different");
      await verifyLocalServer(client);
      await expect(verifyLocalServer(client)).rejects.toMatchObject({ type: "failed_precondition" });
    } finally {
      vi.restoreAllMocks();
      client.end();
    }
  } finally {
    await host.close();
  }
});
