import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createTlsServer } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectNodeAdapter } from "@connectrpc/connect-node";
import { expect, it, vi } from "vitest";
import { closeDb } from "../src/db/index.ts";
import { getCatalog } from "../src/cloud/catalog.ts";
import { resetConfig } from "../src/env.ts";
import { connectLocalHost, connectRemoteHost } from "../src/cloud/host.ts";
import { HostService } from "../src/gen/harness/cloudhost/v1/host_pb.ts";

const handler = connectNodeAdapter({
  routes(router) {
    router.service(HostService, { inspect: async () => ({ engineId: "gvisor", imageIds: ["debian-12", "unknown"] }) });
  },
});

function identity(name: string, san: string) {
  const dir = mkdtempSync(join(tmpdir(), "host-"));
  try {
    execFileSync("openssl", [
      "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "key.pem", "-out", "cert.pem",
      "-days", "1", "-subj", "/CN=" + name, "-addext", "subjectAltName=" + san,
    ], { cwd: dir, stdio: "ignore" });
    return { key: readFileSync(join(dir, "key.pem"), "utf8"), cert: readFileSync(join(dir, "cert.pem"), "utf8") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

it("only reaches the local host through an absolute Unix socket", async () => {
  expect(() => connectLocalHost("")).toThrow();
  expect(() => connectLocalHost("relative.sock")).toThrow();
  const dir = mkdtempSync(join(tmpdir(), "host-"));
  const path = join(dir, "s");
  const server = createServer(handler);
  try {
    await once(server.listen(path), "listening");
    expect((await connectLocalHost(path).inspect({})).engineId).toBe("gvisor");
    await expect(connectLocalHost(join(dir, "missing")).inspect({})).rejects.toThrow();
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it("checks both peers and the exact remote host identity", async () => {
  const client = identity("control", "DNS:control");
  const host = identity("host", "IP:127.0.0.1");
  const other = identity("wrong", "DNS:other");
  const credentials = { ...client, ca: host.cert };
  expect(() => connectRemoteHost("http://host", credentials)).toThrow();
  expect(() => connectRemoteHost("https://user:pass@host", credentials)).toThrow();
  expect(() => connectRemoteHost("https://host", { ...credentials, ca: "" })).toThrow();
  for (const serverId of [host, other]) {
    const server = createTlsServer({ ...serverId, ca: client.cert, requestCert: true, rejectUnauthorized: true }, handler);
    try {
      await once(server.listen(0, "127.0.0.1"), "listening");
      const origin = "https://127.0.0.1:" + (server.address() as AddressInfo).port;
      if (serverId === other) {
        await expect(connectRemoteHost(origin, { ...client, ca: other.cert }).inspect({})).rejects.toThrow(/altnames|not in the cert/i);
        continue;
      }
      expect((await connectRemoteHost(origin, credentials).inspect({})).engineId).toBe("gvisor");
      await expect(connectRemoteHost(origin, { ...client, ca: other.cert }).inspect({})).rejects.toThrow();
      await expect(connectRemoteHost(origin, { ...other, ca: host.cert }).inspect({})).rejects.toThrow();
    } finally {
      server.close();
    }
  }
});

it("advertises only catalog images reported by a ready local host", async () => {
  const dir = mkdtempSync(join(tmpdir(), "catalog-"));
  const path = join(dir, "s");
  const server = createServer(handler);
  const signal = new AbortController().signal;
  vi.stubEnv("HARNESS_CLOUD_HOST_SOCKET", path);
  vi.stubEnv("HARNESS_DATA_DIR", dir);
  resetConfig();
  try {
    const offline = await getCatalog(signal);
    expect(offline.images).toHaveLength(4);
    expect(offline.images.every(image => !image.available)).toBe(true);
    await once(server.listen(path), "listening");
    const ready = await getCatalog(signal);
    expect(ready.images.filter(image => image.available).map(image => image.id)).toEqual(["debian-12"]);
  } finally {
    server.close();
    await closeDb();
    vi.unstubAllEnvs();
    resetConfig();
    rmSync(dir, { recursive: true, force: true });
  }
});
