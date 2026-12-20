import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { GatewayEvent } from "../gateway/types.ts";
import { ApiError } from "../lib/errors.ts";
import type { Principal } from "./devices.ts";

const turns = new Map<string, Principal>();
const MAX_TURNS = 16;
const MAX_USER_TURNS = 2;
const MAX_REQUEST = 16 << 20;
const TURN_TIMEOUT = 10 * 60_000;

/** Resolve a child process credential only during its originating browser turn. */
export function hostedPrincipal(token: string, requiresChat = false): Principal | undefined {
  const p = turns.get(token);
  return requiresChat && p?.hosted?.mode !== "chat" ? undefined : p;
}

/** Run a restricted client with a private empty home, passing only the turn credential and protobuf on stdin. */
export async function* runHostedTurn(binary: string, principal: Principal, request: Uint8Array, signal: AbortSignal, mode: "chat" | "scheduled", connector?: string): AsyncGenerator<GatewayEvent> {
  if (request.length + 32 > MAX_REQUEST) throw new ApiError("invalid_request", "Chat request too large");
  if (turns.size >= MAX_TURNS || [...turns.values()].filter(p => p.user.id === principal.user.id).length >= MAX_USER_TURNS) {
    throw new ApiError("overloaded", "Too many active chat turns");
  }
  signal.throwIfAborted();
  const secret = randomBytes(24).toString("base64url");
  const token = "turn_" + secret;
  if (mode !== "chat") connector = undefined;
  turns.set(token, { ...principal, hosted: { mode, connector } });
  let home: string | undefined;
  try {
    home = await mkdtemp(join(tmpdir(), "harness-turn-"));
    signal.throwIfAborted();
    const child = spawn(binary, ["hosted"], {
      cwd: home, stdio: ["pipe", "pipe", "ignore"],
      env: { HARNESS_CONNECTOR: connector, HARNESS_TURN_MODE: mode, HOME: home, HARNESS_HOME: home, TMPDIR: home, HARNESS_SERVER_URL: "http://127.0.0.1:" + (process.env.PORT || "3000") },
    });
    const stopped = new Promise<number | null>(resolve => {
      child.once("error", () => resolve(null));
      child.once("close", resolve);
    });
    const stop = () => { child.kill("SIGKILL"); };
    const timer = setTimeout(stop, TURN_TIMEOUT);
    signal.addEventListener("abort", stop, { once: true });
    child.stdin.on("error", stop);
    try {
      child.stdin.write(secret);
      child.stdin.end(request);
      // A tool round is an intermediate model message. The browser receives a single
      // continuous reply and may persist it only after the agent exits successfully.
      let started = false;
      let index = 0;
      let text = false;
      let delta: GatewayEvent | undefined;
      let end: GatewayEvent | undefined;
      for await (const line of createInterface({ input: child.stdout })) {
        const data = JSON.parse(line);
        const event = data.type;
        switch (event) {
          case "message_start":
            if (!started) yield { event, data };
            started = true;
            delta = end = undefined;
            break;
          case "content_block_start":
            text = data.content_block?.type === "text";
            if (text) yield { event, data: { ...data, index } };
            break;
          case "content_block_delta":
            if (text && data.delta?.type === "text_delta") yield { event, data: { ...data, index } };
            break;
          case "content_block_stop":
            if (text) yield { event, data: { index: index++ } };
            text = false;
            break;
          case "message_delta": delta = { event, data }; break;
          case "message_stop": end = { event, data }; break;
        }
      }
      const code = await stopped;
      signal.throwIfAborted();
      if (code !== 0 || !end || !started) throw new ApiError("upstream", "Hosted client could not complete the turn");
      if (delta) yield delta;
      yield end;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      if (child.exitCode === null) stop();
      await stopped;
    }
  } finally {
    turns.delete(token);
    if (home) await rm(home, { recursive: true, force: true });
  }
}
