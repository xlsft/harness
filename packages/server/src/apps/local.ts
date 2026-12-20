import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { accessSync, constants } from "node:fs";
import { mkdir, realpath, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { config } from "../env.ts";
import { decryptSecret, encryptSecret } from "../lib/crypto.ts";
import { ApiError } from "../lib/errors.ts";
import type { ConnectTelegramRequest } from "../gen/harness/apps/v1/apps_pb.ts";

type Instance = { child: ChildProcess; credentials: string; origin: string; directory: string; closed: Promise<void> };
const instances = new Map<string, Instance>();
const binary = () => process.env.HARNESS_TELEGRAM_BINARY || "/usr/local/bin/telegram-bot-api";

function directory(id: string) {
  if (!/^[1-9]\d*$/.test(id)) throw new ApiError("invalid_request", "Invalid Telegram bot ID");
  return join(config().dataDir, "telegram", id);
}

async function port() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (!address || typeof address === "string") throw new ApiError("upstream", "Loopback unavailable");
  return address.port;
}

/** Owns one private loopback Bot API process per Telegram bot. Callers serialize lifecycle changes. */
export const local = {
  available() {
    try {
      accessSync(binary(), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  },
  credentials(id: string, request: ConnectTelegramRequest, previous?: string | null) {
    if (request.cloud) {
      if (request.apiId || request.apiHash) throw new ApiError("invalid_request", "Unexpected local credentials");
      return null;
    }
    if (!local.available()) throw new ApiError("invalid_request", "Local Bot API is unavailable");
    if (!request.apiId && !request.apiHash && previous) return previous;
    if (!/^[1-9]\d{0,9}$/.test(request.apiId) || Number(request.apiId) > 2147483647 || !/^[a-f0-9]{32}$/i.test(request.apiHash)) {
      throw new ApiError("invalid_request", "Invalid Telegram application credentials");
    }
    return encryptSecret(request.apiId + ":" + request.apiHash, "telegram-local:" + id);
  },
  inherit(parent: string, id: string, credentials: string | null) {
    if (!credentials) return null;
    return encryptSecret(decryptSecret(credentials, "telegram-local:" + parent), "telegram-local:" + id);
  },
  current(id: string) {
    const instance = instances.get(id);
    if (!instance) throw new ApiError("upstream", "Local Bot API offline");
    return instance;
  },
  async ensure(id: string, credentials: string, onExit: () => void) {
    if (instances.get(id)?.credentials === credentials) return local.current(id);
    const [apiId, apiHash] = decryptSecret(credentials, "telegram-local:" + id).split(":");
    await local.stop(id);
    const root = directory(id);
    await mkdir(root, { recursive: true, mode: 0o700 });
    const path = await realpath(root);
    const number = await port();
    const origin = "http://127.0.0.1:" + number;
    const child = spawn(
      binary(),
      ["--local", "--http-ip-address=127.0.0.1", "--http-port=" + number, "--dir=" + path, "--temp-dir=" + path, "--verbosity=0"],
      {
        cwd: path,
        stdio: "ignore",
        env: { TELEGRAM_API_ID: apiId, TELEGRAM_API_HASH: apiHash, HOME: path },
      },
    );
    const closed = new Promise<void>((resolve) => {
      child.once("error", () => resolve());
      child.once("close", () => resolve());
    });
    const instance = { child, closed, directory: path, credentials, origin };
    instances.set(id, instance);
    void closed.then(() => {
      if (instances.get(id) !== instance) return;
      instances.delete(id);
      onExit();
    });
    for (let i = 0; i < 80 && instances.get(id) === instance; i++) {
      try {
        const probe = await fetch(origin + "/", { redirect: "error", signal: AbortSignal.timeout(400) });
        await probe.body?.cancel();
        if (instances.get(id) === instance) return instance;
      } catch {
        await delay(100);
      }
    }
    if (instances.get(id) === instance) await local.stop(id);
    throw new ApiError("upstream", "Local Bot API failed to start");
  },
  async stop(id: string) {
    const instance = instances.get(id);
    if (!instance) return;
    instances.delete(id);
    instance.child.kill("SIGTERM");
    const timeout = setTimeout(() => instance.child.kill("SIGKILL"), 5000);
    await instance.closed;
    clearTimeout(timeout);
  },
  async remove(id: string) {
    await local.stop(id);
    await rm(directory(id), { recursive: true, force: true });
  },
  async shutdown() {
    await Promise.all(Array.from(instances.keys(), (id) => local.stop(id)));
  },
};
