import { execFileSync } from "node:child_process";
import { createPrivateKey, createPublicKey, X509Certificate } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Writable } from "node:stream";
import type { Client } from "ssh2";
import { expect, it, vi } from "vitest";
import { bootstrap, uninstall } from "../src/cloud/bootstrap.ts";

function connection(status = 0) {
  const chunks: Buffer[] = [];
  const exec = vi.fn((_command: string, ready: (error: null, stream: Writable) => void) => {
    const channel = Object.assign(new Writable({
      write(chunk, _encoding, next) {
        chunks.push(chunk);
        next();
      },
      final(next) {
        channel.emit("exit", status);
        next();
      },
    }), { stderr: new PassThrough(), resume() {} });
    ready(null, channel);
  });
  return { exec, client: { exec } as unknown as Client, archive: () => Buffer.concat(chunks) };
}

it.each(["host.example.org", "192.0.2.10", "2001:db8::1"])("issues isolated TLS identities for %s and transfers only the server key", async address => {
  const dir = await mkdtemp(join(tmpdir(), "bootstrap-test-"));
  vi.stubEnv("HARNESS_CLOUDHOST_ASSETS", dir);
  try {
    await writeFile(join(dir, "harness-cloudhost"), "binary");
    await writeFile(join(dir, "harness-client"), "amd64 client");
    await writeFile(join(dir, "harness-cloudhost.service"), "unit");
    const ssh = connection();
    const persist = vi.fn(async () => {
      expect(ssh.exec).toHaveBeenCalledTimes(1);
      expect(ssh.archive()).toHaveLength(0);
    });
    const credentials = await bootstrap(ssh.client, address, persist);
    expect(persist).toHaveBeenCalledWith(credentials);
    expect(ssh.exec.mock.calls[0]![0]).toContain("test ! -e /etc/harness-cloudhost");
    const command = ssh.exec.mock.calls[1]![0];
    expect(command).toMatch(/apt-get install .*openssh-client/);
    expect(command).toContain("command -v ssh");
    expect(command).toContain("-listen :9443");
    expect(command).toContain("install -D -m 0755 harness-client /usr/local/lib/harness-cloudhost/harness-client");
    expect(command).toContain("flock -n 9");
    expect(command).toContain("getent passwd harness-transfer");
    expect(command).toContain("test -L /var/lib/harness-transfer");
    expect(command).toContain("useradd --system --user-group --no-create-home --home-dir /var/lib/harness-transfer --shell /bin/sh --password '*' harness-transfer");
    expect(command).toContain("install -d -o root -g root -m 0755 /var/lib/harness-transfer /var/lib/harness-transfer/.ssh");
    expect(command).not.toContain("authorized_keys");
    expect(command).not.toContain("PRIVATE KEY");
    expect(command).not.toContain(address);
    expect(command.indexOf("sha512sum --check")).toBeGreaterThan(0);
    expect(command.indexOf("sha512sum --check")).toBeLessThan(command.indexOf("tar --zstd"));
    execFileSync("sh", ["-n", "-c", command]);
    await writeFile(join(dir, "payload.tar"), ssh.archive());
    expect(execFileSync("tar", ["-tf", "payload.tar"], { cwd: dir, encoding: "utf8" }).trim().split("\n")).toEqual([
      "harness-cloudhost", "harness-client", "harness-cloudhost.service", "ca.pem", "host.pem", "host.key",
    ]);
    execFileSync("tar", ["-xf", "payload.tar"], { cwd: dir });
    const ca = new X509Certificate(credentials.ca);
    const server = new X509Certificate(await readFile(join(dir, "host.pem")));
    const client = new X509Certificate(credentials.cert);
    expect(client.verify(ca.publicKey)).toBe(true);
    expect(server.verify(ca.publicKey)).toBe(true);
    expect(client.checkPrivateKey(createPrivateKey(credentials.key))).toBe(true);
    expect(server.publicKey.equals(createPublicKey(await readFile(join(dir, "host.key"))))).toBe(true);
    expect(server.checkPrivateKey(createPrivateKey(credentials.key))).toBe(false);
    expect(client.keyUsage).toEqual(["1.3.6.1.5.5.7.3.2"]);
    expect(server.keyUsage).toEqual(["1.3.6.1.5.5.7.3.1"]);
    expect(server.checkHost(address) ?? server.checkIP(address)).toBeTruthy();
    expect(new URL(credentials.origin).port).toBe("9443");
    await expect(bootstrap(connection(42).client, address, persist)).rejects.toMatchObject({ type: "conflict" });
    expect(persist).toHaveBeenCalledTimes(1);
    const unregistered = connection();
    await expect(bootstrap(unregistered.client, address, async () => {
      throw new Error("database offline");
    })).rejects.toMatchObject({ type: "failed_precondition" });
    expect(unregistered.exec).toHaveBeenCalledTimes(1);
    expect(unregistered.archive()).toHaveLength(0);
  } finally {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
});

it("rejects injected SAN extensions before opening a channel", async () => {
  const ssh = connection();
  await expect(bootstrap(ssh.client, "host\nsubjectAltName=DNS:other", vi.fn())).rejects.toMatchObject({ type: "invalid_request" });
  expect(ssh.exec).not.toHaveBeenCalled();
});

it("checks the dedicated CA and empty disk directory before stopping the unit", async () => {
  const ssh = connection();
  await uninstall(ssh.client, "private-test-ca");
  const script = ssh.exec.mock.calls[0]![0];
  execFileSync("sh", ["-n", "-c", script]);
  expect(script).not.toContain("private-test-ca");
  const stop = script.indexOf("systemctl disable --now harness-cloudhost.service");
  expect(stop).toBeGreaterThan(0);
  expect(script.slice(0, stop)).toContain("empty /var/lib/harness-cloudhost");
  expect(script.slice(0, stop)).toContain("sha256sum /etc/harness-cloudhost/ca.pem");
  expect(script).not.toContain("rm -r");
  expect(script).not.toContain("/usr/local/bin/runsc");
  expect(script).toContain("userdel harness-transfer");
  const manual = connection(1);
  await expect(uninstall(manual.client)).rejects.toMatchObject({ type: "failed_precondition" });
  expect(manual.exec.mock.calls[0]![0]).toContain("test ! -e /etc/harness-cloudhost");
});
