import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { expect, test, vi } from "vitest";
import { connections } from "../src/apps/connections.ts";
import { identity } from "../src/apps/identity.ts";
import { local } from "../src/apps/local.ts";
import { getDb, schema } from "../src/db/index.ts";
import { config } from "../src/env.ts";
import { authenticateAccessToken } from "../src/services/devices.ts";
import { deviceLogin, startTestServer } from "./helpers/server.ts";

// Run actual child processes with a minimal loopback Telegram endpoint, without network credentials.
test.skipIf(process.platform === "win32")(
  "RPC isolates two local bots, rotates keys and enforces directory changes",
  async () => {
    const server = await startTestServer();
    try {
      const binary = join(config().dataDir, "telegram-test.cjs");
      await writeFile(
        binary,
        "#!" +
          process.execPath +
          "\n" +
          `
      const port = Number(process.argv.find(x => x.startsWith("--http-port=")).split("=")[1]);
      if (process.env.HARNESS_SECRET || !process.env.TELEGRAM_API_HASH) process.exit(9);
      require("node:http").createServer((req,res) => {
        const id = Number(req.url.split(":")[0].slice(4));
        let result = true;
        if (req.url.endsWith("/getMe")) result = { id, username: "bot_" + id, is_bot:true };
        if (req.url.endsWith("/getWebhookInfo")) result = { url:"" };
        if (req.url === "/") result = process.env.TELEGRAM_API_ID;
        res.end(JSON.stringify({ok:true,result}));
      }).listen(port, "127.0.0.1");
    `,
        { mode: 0o700 },
      );
      vi.stubEnv("HARNESS_TELEGRAM_BINARY", binary);
      const { accessToken } = await deviceLogin(server);
      const p = (await authenticateAccessToken(accessToken))!;
      const rpc = server.as(accessToken).apps;
      const real = globalThis.fetch;
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (url.hostname !== "api.telegram.org") return real(input, init);
        const id = Number(url.pathname.split(":")[0]!.slice(4));
        if (url.pathname.endsWith("/getUpdates"))
          return new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("stopped"))));
        return Response.json({
          ok: true,
          result: url.pathname.endsWith("/getWebhookInfo")
            ? { url: "" }
            : url.pathname.endsWith("/getMe")
              ? { id, username: "bot_" + id, is_bot: true }
              : true,
        });
      });
      await expect(server.apps.listApps({})).rejects.toThrow();
      const hash = "a".repeat(32);
      const token = (id: string) => id + ":" + "x".repeat(36);
      const probe = async (id: string) => (await (await fetch(local.current(id).origin)).json()).result;
      await expect(rpc.connectTelegram({ token: token("123") })).rejects.toThrow();
      await rpc.connectTelegram({ token: token("123"), apiId: "4321", apiHash: hash });
      const result = await rpc.connectTelegram({ token: token("234"), apiId: "5432", apiHash: "b".repeat(32) });
      expect(result.apps).toHaveLength(2);
      expect(JSON.stringify(result)).not.toContain(hash);
      expect(JSON.stringify(result)).not.toContain(token("123"));
      expect(local.current("123").origin).not.toEqual(local.current("234").origin);
      const one = local.current("123");
      const two = local.current("234");
      expect(one.directory).not.toEqual(two.directory);
      expect(await probe("123")).toEqual("4321");
      expect(await probe("234")).toEqual("5432");
      const db = getDb();
      const row = async () => (await db.query.chatApp.findFirst({ where: eq(schema.chatApp.id, "123") }))!;
      expect((await row()).localCredentials).not.toContain(hash);
      await db.insert(schema.directoryGroup).values({ id: "g", name: "Engineering", source: "local", createdAt: new Date(), updatedAt: new Date() });
      await identity.bind("123", "77", p.user.id);
      await rpc.updateTelegram({ id: "123", settings: { directoryGroupIds: ["g"], groupIds: ["-42"] } });
      expect(local.current("123").child.pid).toBe(one.child.pid);
      await expect(identity.resolve(await row(), "77")).rejects.toMatchObject({ type: "permission" });
      await db.insert(schema.directoryGroupMember).values({ userId: p.user.id, groupId: "g" });
      expect((await identity.resolve(await row(), "77"))?.principal.user.id).toBe(p.user.id);
      await db.delete(schema.directoryGroupMember).where(eq(schema.directoryGroupMember.groupId, "g"));
      await expect(identity.resolve(await row(), "77")).rejects.toMatchObject({ type: "permission" });
      await expect(rpc.updateTelegram({ id: "123", settings: { token: token("234") } })).rejects.toThrow();
      await expect(rpc.updateTelegram({ id: "123", settings: { apiId: "456" } })).rejects.toThrow();
      expect((await row()).groupIds).toEqual(["-42"]);
      await rpc.updateTelegram({ id: "123", settings: { apiId: "6543", apiHash: hash } });
      expect(await probe("123")).toBe("6543");
      expect(local.current("123").child.pid).not.toBe(one.child.pid);
      expect(local.current("234").child.pid).toBe(two.child.pid);
      await connections.stop();
      await connections.start();
      await vi.waitFor(async () => expect(await probe("123")).toBe("6543"), { timeout: 5000 });
      await rpc.updateTelegram({ id: "123", settings: { cloud: true } });
      expect(() => local.current("123")).toThrow();
      expect((await row()).localCredentials).toBeNull();
      expect(await probe("234")).toBe("5432");
      await rpc.disconnectApp({ id: "234" });
      expect(existsSync(two.directory)).toBe(false);
      expect((await rpc.listApps({})).apps.map((item) => item.id)).toEqual(["123"]);
      await rpc.disconnectApp({ id: "123" });
    } finally {
      await connections.stop();
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      await server.close();
    }
  },
  30000,
);
