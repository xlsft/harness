import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { fromJsonString, toJsonString } from "@bufbuild/protobuf";
import { and, eq, gt, lte } from "drizzle-orm";
import ssh2, { type Client } from "ssh2";
import { ensureDb, getDb, schema } from "../db/index.ts";
import { InspectHostKeyRequestSchema, type InspectHostKeyRequest, type PrepareHostRequest, type RemoveHostRequest } from "../gen/harness/cloud/v1/cloud_pb.ts";
import { ApiError } from "../lib/errors.ts";
import { newId } from "../lib/ids.ts";

const SSH_TIMEOUT_MS = 15_000;
const SSH_INSPECTION_TTL_MS = 5 * 60_000;
const plans = schema.cloudPlan;

function endpoint(request: InspectHostKeyRequest) {
  const host = request.address.trim();
  const port = request.port ?? 22;
  const validName = host.length <= 253 && host.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
  if ((!isIP(host) && !validName) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ApiError("invalid_request", "Invalid SSH address or port");
  }
  return { host, port };
}

function fingerprint(key: Buffer) {
  return "SHA256:" + createHash("sha256").update(key).digest("base64").replace(/=+$/, "");
}

async function handshake(target: ReturnType<typeof endpoint>, verify: (key: Buffer) => boolean, credentials?: { username: string; password: string }) {
  const client = new ssh2.Client();
  return new Promise<Client>((resolve, reject) => {
    const failure = () => {
      client.destroy();
      reject(new ApiError("failed_precondition", "SSH handshake or authentication failed"));
    };
    client.on("error", failure);
    client.once("close", failure);
    client.once("ready", () => {
      client.off("close", failure);
      resolve(client);
    });
    try {
      client.connect({
        ...target,
        username: credentials?.username ?? "inspect",
        password: credentials?.password,
        authHandler: credentials ? ["password"] : [],
        hostVerifier: verify,
        readyTimeout: SSH_TIMEOUT_MS,
      });
    } catch {
      failure();
    }
  });
}

/**
 * @param actorId Authenticated host manager.
 * @param request SSH endpoint without credentials.
 * @returns An expiring, single-use host key review bound to this manager and endpoint.
 */
export async function inspectHostKey(actorId: string, request: InspectHostKeyRequest) {
  const target = endpoint(request);
  let inspected: { algorithm: string; fingerprintSha256: string } | undefined;
  try {
    const client = await handshake(target, key => {
      const parsed = ssh2.utils.parseKey(key);
      if (!(parsed instanceof Error) && !Array.isArray(parsed)) {
        inspected = { algorithm: parsed.type, fingerprintSha256: fingerprint(key) };
      }
      // Inspection ends at key exchange. Never proceed to SSH authentication.
      return false;
    });
    client.destroy();
  } catch (error) {
    if (!inspected) throw error;
  }
  if (!inspected) throw new ApiError("failed_precondition", "SSH host key unavailable");
  await ensureDb();
  const inspectionId = newId("inspection", 24);
  const expiresAt = new Date(Date.now() + SSH_INSPECTION_TTL_MS);
  const serialized = toJsonString(InspectHostKeyRequestSchema, { ...request, address: target.host, port: target.port });
  const db = getDb();
  await db.delete(plans).where(and(eq(plans.kind, "ssh"), lte(plans.expiresAt, new Date())));
  await db.insert(plans).values({
    id: inspectionId, actorId, kind: "ssh", request: serialized, fingerprint: inspected.fingerprintSha256, expiresAt,
  });
  return { inspectionId, ...inspected, expiresAt: expiresAt.toISOString() };
}

/**
 * @param actorId Authenticated manager who inspected the host.
 * @param request Explicit confirmation and ephemeral bootstrap credentials.
 * @returns An authenticated SSH client owned by the caller and its verified address.
 */
export async function connectPinned(actorId: string, request: PrepareHostRequest | RemoveHostRequest) {
  if (!request.username.trim() || !request.password || !request.confirmedFingerprintSha256 || !request.inspectionId) {
    throw new ApiError("invalid_request", "Confirm the SSH host key and supply credentials");
  }
  await ensureDb();
  const [plan] = await getDb().delete(plans).where(and(
    eq(plans.id, request.inspectionId), eq(plans.actorId, actorId), eq(plans.kind, "ssh"),
    eq(plans.fingerprint, request.confirmedFingerprintSha256), gt(plans.expiresAt, new Date()),
  )).returning();
  if (!plan) throw new ApiError("conflict", "SSH host key confirmation is invalid or expired");
  const target = endpoint(fromJsonString(InspectHostKeyRequestSchema, plan.request));
  const client = await handshake(target, key => fingerprint(key) === plan.fingerprint, {
    username: request.username, password: request.password,
  });
  return { client, address: target.host };
}

/**
 * Reject a mistaken SSH destination before changing the machine. Docker on
 * Linux shares the host boot ID. The SSH fingerprint remains the trust anchor.
 * @param client Authenticated connection with the operator-confirmed key.
 */
export async function verifyLocalServer(client: Client) {
  const path = "/proc/sys/kernel/random/boot_id";
  const expected = (await fs.readFile(path, "utf8")).trim();
  if (!expected) throw new ApiError("failed_precondition", "Missing server boot ID");
  await new Promise<void>((resolve, reject) => {
    const fail = () => {
      clearTimeout(timer);
      reject(new ApiError("failed_precondition", "Cannot verify the local server"));
    };
    const timer = setTimeout(fail, SSH_TIMEOUT_MS);
    client.exec("cat " + path, (error, channel) => {
      if (error) return fail();
      let output = "";
      channel.once("error", fail);
      channel.on("data", (chunk: Buffer) => {
        if (output.length + chunk.length > 64) return fail();
        output += chunk;
      });
      channel.stderr.resume();
      channel.once("close", (code: number) => {
        clearTimeout(timer);
        if (code !== 0 || output.trim() !== expected) return fail();
        resolve();
      });
      channel.end();
    });
  });
}
