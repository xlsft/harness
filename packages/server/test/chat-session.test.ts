import { expect, test } from "vitest";
import { openThread } from "../src/apps/session.ts";
import { getDb, schema } from "../src/db/index.ts";
import { authenticateAccessToken } from "../src/services/devices.ts";
import { deleteSession, getSessionTranscript, listSessions, searchTranscripts } from "../src/services/sessions.ts";
import { deviceLogin, startTestServer } from "./helpers/server.ts";

test("chat sessions resume only through their own link and topic, never through sync", async () => {
  const server = await startTestServer();
  try {
    const p = (await authenticateAccessToken((await deviceLogin(server)).accessToken))!;
    await getDb().insert(schema.chatApp).values({ id: "1", username: "test", token: "test", cloud: true, userIds: [] });
    await getDb().insert(schema.chatLink).values({ id: "link", userId: p.user.id, sender: "2", appId: "1" });
    const thread = await openThread(p, "link", "2:42");
    await thread.append("confidential", "answer");
    expect(await (await openThread(p, "link", "2:42")).read()).toEqual([
      { role: "user", content: "confidential" },
      { role: "assistant", content: "answer" },
    ]);
    expect(await (await openThread(p, "link", "2:43")).read()).toEqual([]);
    expect((await listSessions(p, { includeArchived: true })).sessions).toEqual([]);
    expect(await searchTranscripts(p, "confidential")).toEqual([]);
    await expect(getSessionTranscript(p, thread.id, 0)).rejects.toMatchObject({ type: "not_found" });
    await expect(deleteSession(p, thread.id)).rejects.toMatchObject({ type: "not_found" });
    for (let turn = 0; turn < 14; turn++) await thread.append("question " + turn, "reply " + turn);
    const resumed = await openThread(p, "link", "2:42");
    await resumed.fork("2:44", 28);
    const branch = await openThread(p, "link", "2:44");
    expect(branch.row?.lastSeq).toBe(28);
    expect((await branch.read(2))[0]?.content).toBe("confidential");
    expect((await branch.read()).at(-1)?.content).toBe("reply 12");
    const all = await openThread(p, "link", "2:0");
    await all.settings({ chatModel: "router" });
    const next = await openThread(p, "link", "2:45");
    expect(await next.resolveModel("main")).toBe("router");
    await all.settings({ chatModel: "second" });
    expect(await (await openThread(p, "link", "2:45")).resolveModel("main")).toBe("router");
    expect(await branch.resolveModel("main")).toBe("main");
    await next.settings({ chatModel: "local" });
    expect(await (await openThread(p, "link", "2:46")).resolveModel("main")).toBe("second");
    expect(await (await openThread(p, "link", "2:45")).resolveModel("main")).toBe("local");
    await thread.reset();
    expect((await branch.read()).at(-1)?.content).toBe("reply 12");
    expect(await (await openThread(p, "link", "2:42")).read()).toEqual([]);
  } finally {
    await server.close();
  }
});
