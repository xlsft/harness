import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { once } from "node:events";
import { describe, expect, it } from "vitest";
import { guardedFetch } from "../src/lib/ssrf.ts";
import { HARNESS_USER_AGENT, harnessFetch, withHarnessUserAgent } from "../src/lib/user-agent.ts";
import { GuardedWebSocketTransport } from "../src/mcp/ws-transport.ts";

async function listen(server: ReturnType<typeof createServer>): Promise<string> {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function close(server: ReturnType<typeof createServer>) {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

describe("Harness User-Agent", () => {
  it("overrides caller values and preserves Authorization across same-origin redirects and direct fetch", async () => {
    const seen = new Map<string, IncomingMessage["headers"]>();
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      seen.set(req.url!, { ...req.headers });
      if (req.url === "/start") {
        res.writeHead(302, { location: "/final" }).end();
      } else {
        res.writeHead(200, { "content-type": "text/plain" }).end("ok");
      }
    });
    const base = await listen(server);
    try {
      const redirected = await guardedFetch(`${base}/start`, {
        allowPrivateNetwork: true,
        headers: { authorization: "Bearer redirect", "user-agent": "wrong" },
      });
      expect(await redirected.text()).toBe("ok");
      expect(seen.get("/start")).toMatchObject({ authorization: "Bearer redirect", "user-agent": HARNESS_USER_AGENT });
      expect(seen.get("/final")).toMatchObject({ authorization: "Bearer redirect", "user-agent": HARNESS_USER_AGENT });

      const direct = await harnessFetch(`${base}/direct`, { headers: { authorization: "Bearer direct", "user-agent": "old" } });
      await direct.body?.cancel();
      expect(seen.get("/direct")).toMatchObject({ authorization: "Bearer direct", "user-agent": HARNESS_USER_AGENT });
    } finally {
      await close(server);
    }
  });

  it("merges every HeadersInit form and forces the exact product value", () => {
    expect(withHarnessUserAgent([["authorization", "Bearer array"], ["user-agent", "wrong"]])).toEqual({ authorization: "Bearer array", "user-agent": HARNESS_USER_AGENT });
    expect(withHarnessUserAgent(new Headers({ "x-test": "yes" }))).toEqual({ "x-test": "yes", "user-agent": HARNESS_USER_AGENT });
    expect(HARNESS_USER_AGENT).toBe("xlsft\\`s harness");
  });

  it("sends the same User-Agent and Authorization in the MCP WebSocket handshake", async () => {
    let headers: IncomingMessage["headers"] | undefined;
    let upgraded: import("node:stream").Duplex | undefined;
    const server = createServer();
    server.on("upgrade", (req, socket) => {
      headers = { ...req.headers };
      upgraded = socket;
      const accept = createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: mcp\r\n\r\n`);
    });
    const base = await listen(server);
    const transport = new GuardedWebSocketTransport(new URL(`${base.replace("http:", "ws:")}/mcp`), { authorization: "Bearer ws" }, true);
    try {
      await transport.start();
      expect(headers).toMatchObject({ authorization: "Bearer ws", "user-agent": HARNESS_USER_AGENT });
    } finally {
      await transport.close();
      upgraded?.destroy();
      await close(server);
    }
  });
});
