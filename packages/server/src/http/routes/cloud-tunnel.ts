import { defineWebSocketHandler } from "h3";
import { openTunnel } from "../../cloud/tunnel.ts";
import { ApiError } from "../../lib/errors.ts";

const TUNNEL_BUFFER_BYTES = 256 * 1024;

export default defineWebSocketHandler(() => {
  let tunnel: Awaited<ReturnType<typeof openTunnel>> | undefined;
  return {
    async upgrade(request) {
      if (request.headers.has("origin")) return new Response(null, { status: 403 });
      const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
      if (!token) return new Response(null, { status: 401 });
      const { pathname, searchParams: params } = new URL(request.url, "http://localhost");
      try {
        if (pathname === "/api/cloud/ssh") {
          tunnel = await openTunnel(token, { kind: "ssh", instanceId: params.get("instanceId") ?? "" });
          return { perMessageDeflate: false, headers: {
            "X-Harness-SSH-User": "harness", "X-Harness-SSH-Host-Key": tunnel.hostKey!,
          } };
        }
        const port = params.get("port") ?? "";
        if (pathname !== "/api/cloud/preview" || !/^[1-9][0-9]{0,4}$/.test(port)) return new Response(null, { status: 400 });
        tunnel = await openTunnel(token, {
          kind: "preview", sessionId: params.get("sessionId") ?? "", name: params.get("name") ?? "", port: Number(port),
        });
        return { perMessageDeflate: false };
      } catch (error) {
        return new Response(null, { status: error instanceof ApiError ? error.status : 502 });
      }
    },
    async open(peer) {
      if (!tunnel || tunnel.signal.aborted) return peer.close(1008);
      const disconnect = () => peer.close();
      tunnel.signal.addEventListener("abort", disconnect, { once: true });
      try {
        for await (const bytes of tunnel.read()) {
          peer.send(bytes);
          if (peer.bufferedAmount > TUNNEL_BUFFER_BYTES) await peer.waitForDrain({ signal: tunnel.signal });
        }
      } catch {
        peer.close(1011);
      } finally {
        tunnel.close();
        tunnel.signal.removeEventListener("abort", disconnect);
      }
    },
    message(peer, message) {
      if (!tunnel || typeof message.rawData === "string") return peer.close(1003);
      tunnel.write(message.uint8Array());
    },
    error() { tunnel?.close(); },
    close() { tunnel?.close(); },
  };
});
