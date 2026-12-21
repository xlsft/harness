import { PassThrough } from "node:stream";
import { Code, ConnectError } from "@connectrpc/connect";
import { ApiError } from "../lib/errors.ts";
import { sha256 } from "../lib/ids.ts";
import { authenticateAccessHash } from "../services/devices.ts";
import { instanceFor, previewTarget } from "./binding.ts";
import { clientForHost, inspectSessionHost, tunnelClient } from "./host.ts";

const TUNNEL_FRAME_BYTES = 64 * 1024;
const TUNNEL_QUEUE_BYTES = 16 * TUNNEL_FRAME_BYTES;
const TUNNEL_CONNECT_MS = 15_000;
const TUNNEL_RECHECK_MS = 2000;
const TUNNEL_LIFETIME_MS = 60 * 60_000;

/**
 * @param token Device bearer token.
 * @param route Bound session preview or an assigned cloud machine.
 * @returns A bounded duplex channel after the host accepts the request.
 */
export async function openTunnel(token: string, route:
  | { kind: "preview"; sessionId: string; name: string; port: number }
  | { kind: "ssh"; instanceId: string }
) {
  if (!token.startsWith("hat_")) throw new ApiError("authentication", "Device token required");
  if (route.kind === "preview" && (!route.name || !Number.isInteger(route.port) || route.port < 1 || route.port > 65535)) {
    throw new ApiError("invalid_request", "Invalid preview endpoint");
  }
  const hash = sha256(token);
  async function authorize() {
    const principal = await authenticateAccessHash(hash);
    if (!principal) throw new ApiError("authentication", "Device token expired");
    const userId = principal.user.id;
    const target = route.kind === "ssh"
      ? await instanceFor(userId, route.instanceId)
      : await previewTarget(userId, route.sessionId, route.name);
    if (target.state !== "running") throw new ApiError("failed_precondition", "Instance is not running");
    return { ...target, userId };
  }
  const target = await authorize();
  const host = await clientForHost(target.hostId);
  const report = await inspectSessionHost(host);
  if (route.kind === "ssh" ? !report.supportsSsh : !report.supportsPreview) {
    throw new ApiError("failed_precondition", "Update Hypervisor to support this connection");
  }
  if (route.kind === "ssh") {
    try {
      await host.ensureUser({ instanceId: target.instanceId, userId: target.userId, login: target.login }, { timeoutMs: 15_000 });
    } catch (error) {
      if (error instanceof ConnectError && (error.code === Code.FailedPrecondition || error.code === Code.NotFound)) {
        throw new ApiError("failed_precondition", "Instance is not ready for sessions");
      }
      if (error instanceof ConnectError && error.code === Code.DeadlineExceeded) {
        throw new ApiError("upstream", "Cloud account setup timed out", { status: 504 });
      }
      throw error;
    }
  }
  const client = await tunnelClient(target.hostId);
  const controller = new AbortController();
  const { signal } = controller;
  const input = new PassThrough({ highWaterMark: TUNNEL_QUEUE_BYTES });
  let recheck: NodeJS.Timeout | undefined;
  const deadline = setTimeout(close, TUNNEL_CONNECT_MS);
  function close() {
    clearTimeout(deadline);
    clearTimeout(recheck);
    controller.abort();
    input.destroy();
  }
  async function check() {
    try {
      const active = await authorize();
      if (active.instanceId !== target.instanceId || active.hostId !== target.hostId ||
        active.userId !== target.userId || active.revision !== target.revision) return close();
      if (!signal.aborted) recheck = setTimeout(check, TUNNEL_RECHECK_MS);
    } catch {
      close();
    }
  }
  async function* requests() {
    yield { instanceId: target.instanceId, userId: target.userId, login: target.login, port: route.kind === "preview" ? route.port : undefined };
    for await (const chunk of input) {
      const bytes: Buffer = chunk;
      for (let n = 0; n < bytes.length; n += TUNNEL_FRAME_BYTES) {
        yield { data: bytes.subarray(n, n + TUNNEL_FRAME_BYTES) };
      }
    }
  }
  try {
    const options = { signal, timeoutMs: TUNNEL_LIFETIME_MS };
    const response = route.kind === "preview" ? client.preview(requests(), options) : client.sSH(requests(), options);
    const output = response[Symbol.asyncIterator]();
    const ready = await output.next();
    if (ready.done || ready.value.data.length) throw new Error("Missing preview acknowledgement");
    let hostKey: string | undefined;
    if (route.kind === "ssh") {
      const blob = "hostKey" in ready.value ? Buffer.from(ready.value.hostKey) : undefined;
      if (!blob || blob.length !== 51 || blob.readUInt32BE() !== 11 || blob.toString("ascii", 4, 15) !== "ssh-ed25519"
        || blob.readUInt32BE(15) !== 32) throw new Error("Invalid guest host key");
      hostKey = "ssh-ed25519 " + blob.toString("base64");
    }
    await check();
    signal.throwIfAborted();
    return {
      close,
      signal,
      hostKey,
      write(bytes: Uint8Array) {
        if (signal.aborted || !bytes.length || bytes.length > TUNNEL_FRAME_BYTES || !input.write(bytes)) close();
      },
      async *read() {
        clearTimeout(deadline);
        try {
          for (let next = await output.next(); !next.done; next = await output.next()) {
            if (signal.aborted || next.value.data.length > TUNNEL_FRAME_BYTES) return;
            yield next.value.data;
          }
        } finally {
          close();
        }
      },
    };
  } catch {
    close();
    throw new ApiError("upstream", "Cloud connection unavailable");
  }
}
