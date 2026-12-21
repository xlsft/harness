import { connect } from "node:net";
import { eq } from "drizzle-orm";
import { getDb, schema } from "../db/index.ts";
import { decryptSecret, deriveKey } from "../lib/crypto.ts";
import type { Resources } from "../gen/harness/cloud/v1/cloud_pb.ts";
import type { bootstrap } from "./bootstrap.ts";
import { config } from "../env.ts";
import { ApiError } from "../lib/errors.ts";
import { isAbsolute } from "node:path";
import { Code, ConnectError, createClient, type Client } from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-node";
import { HostService } from "../gen/harness/cloudhost/v1/host_pb.ts";

/** Inspect the session host within the browser's 15-second connection budget.
 * @param host Hypervisor selected by the authorized instance placement.
 * @param signal Cancellation of the initiating request.
 * @returns The live capabilities required before provisioning or opening a stream.
 */
export async function inspectSessionHost(host: Client<typeof HostService>, signal?: AbortSignal) {
  try {
    return await host.inspect({}, { signal, timeoutMs: 10_000 });
  } catch (error) {
    if (error instanceof ConnectError && error.code === Code.DeadlineExceeded) {
      throw new ApiError("upstream", "Hypervisor inspection timed out", { status: 504 });
    }
    throw error;
  }
}

/**
 * @param socketPath Absolute path to the built-in host's private Unix socket.
 * @returns A HostService client that never falls back to a TCP connection.
 */
export function connectLocalHost(socketPath: string): Client<typeof HostService> {
  if (!isAbsolute(socketPath) || socketPath.includes("\0")) throw new Error("Expected an absolute cloud host socket path");
  return createClient(HostService, createConnectTransport({
    httpVersion: "1.1",
    baseUrl: "http://localhost",
    nodeOptions: { socketPath, agent: false },
  }));
}

/**
 * @param origin HTTPS origin of the registered host, matching its certificate.
 * @param credentials Dedicated host trust root, client certificate and private key in PEM format.
 * @returns A private HostService client authenticated in both directions.
 */
export function connectRemoteHost(origin: string, credentials: { ca: string; cert: string; key: string }): Client<typeof HostService> {
  const url = new URL(origin);
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Expected a cloud host HTTPS origin");
  }
  const { ca, cert, key } = credentials;
  if (!ca?.trim() || !cert?.trim() || !key?.trim()) throw new Error("Cloud host mTLS credentials are required");
  return createClient(HostService, createConnectTransport({
    httpVersion: "1.1",
    baseUrl: url.origin,
    nodeOptions: { ca, cert, key, rejectUnauthorized: true, agent: false },
  }));
}

/** Opens the authenticated host credentials and initial inspection bound to this registration. */
export function openRegistration(row: typeof schema.cloudRegistration.$inferSelect) {
  const data: Awaited<ReturnType<typeof bootstrap>> & {
    hardware?: Pick<Resources, "vcpu" | "ramGib" | "diskGib">;
    engineId: string;
    fingerprint: string;
  } = JSON.parse(decryptSecret(row.credentials, row.id, deriveKey("cloud-host")));
  return data;
}

async function registrationFor(id: string) {
  const r = schema.cloudRegistration;
  const [row] = await getDb().select().from(r).where(eq(r.hostId, id));
  if (!row && id !== "local") throw new ApiError("failed_precondition", "Host has no registered credentials");
  return row;
}

/** @returns The address a peer must dial for a host-to-host disk transfer. */
export async function transferAddress(id: string): Promise<string> {
  const row = await registrationFor(id);
  if (row && id !== "local") return row.address;
  return process.env.HARNESS_CLOUD_TRANSFER_ADDRESS?.trim() || row?.address || "";
}

/**
 * @param id Registered host identity from placement, never an endpoint supplied by a guest.
 * @returns A client scoped to this host. Unknown IDs cannot fall back to the local socket.
 */
export async function clientForHost(id: string) {
  const row = await registrationFor(id);
  if (!row) return connectLocalHost(config().cloudHostSocket);
  const credentials = openRegistration(row);
  return connectRemoteHost(credentials.origin, credentials);
}

/**
 * Rejects a host downgraded since admission before it can ignore required features.
 * @param client Selected Hypervisor connection.
 * @param instance Instance policy and installed software.
 * @param signal Reconciliation cancellation.
 */
export async function assertHostSupport(
  client: Client<typeof HostService>,
  instance: Pick<typeof schema.cloudInstance.$inferSelect, "allowInternet" | "softwareIds">,
  signal: AbortSignal,
) {
  const podman = instance.softwareIds.includes("podman");
  if (instance.allowInternet && !podman) return;
  const report = await client.inspect({}, { signal, timeoutMs: 3000 });
  if (podman && !report.supportsPodman) throw new ConnectError("Host does not support Podman", Code.FailedPrecondition);
  if (!instance.allowInternet && !report.supportsInternetPolicy) throw new ConnectError("Host cannot disable internet access", Code.FailedPrecondition);
}

/**
 * @param id Placement from the authorized session binding.
 * @returns A duplex HTTP/2 transport reserved for the private cloud tunnels.
 */
export async function tunnelClient(id: string) {
  const socketPath = config().cloudHostSocket;
  const row = await registrationFor(id);
  if (!row && !isAbsolute(socketPath)) throw new Error("Expected an absolute cloud host socket path");
  const remote = row ? openRegistration(row) : undefined;
  if (remote && new URL(remote.origin).protocol !== "https:") throw new Error("Expected a secure cloud host");
  return createClient(HostService, createConnectTransport({
    httpVersion: "2",
    baseUrl: remote?.origin ?? "http://localhost",
    idleConnectionTimeoutMs: 1000,
    readMaxBytes: 66 * 1024,
    writeMaxBytes: 66 * 1024,
    nodeOptions: remote
      ? { ca: remote.ca, cert: remote.cert, key: remote.key, rejectUnauthorized: true }
      : { createConnection: () => connect(socketPath) },
  }));
}
