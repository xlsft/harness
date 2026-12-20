import { randomUUID } from "node:crypto";
import { create } from "@bufbuild/protobuf";
import { and, eq, sql } from "drizzle-orm";
import { getDb, schema } from "../db/index.ts";
import type { Message } from "../gateway/types.ts";
import { SessionInfoSchema } from "../gen/harness/agent/v1/agent_pb.ts";
import { decryptSecret, encryptSecret } from "../lib/crypto.ts";
import type { Principal } from "../services/devices.ts";
import { appendSessionEvents, deleteSession, getSessionTranscript, sessionView, upsertSession } from "../services/sessions.ts";

import type { AnswerVersion } from "./render.ts";

const CHAT_CONTEXT_ENTRIES = 24;

/** Persist only delivery identifiers so reactions can find the original private session after restart. */
export async function recordReply(appId: string, chatId: number, messageId: number, sessionId: string) {
  if (!messageId) return;
  const key = [appId, "reply", chatId, messageId, sessionId].join(":");
  await getDb().insert(schema.chatReceipt).values({ appId, key }).onConflictDoNothing();
}

/** Resolve a Telegram reaction without guessing the topic for untracked or reset conversations. */
export async function resolveReply(appId: string, sender: string, chatId: number, messageId: number) {
  const { syncSession: session, chatLink: link, chatReceipt: receipt } = schema;
  const prefix = [appId, "reply", chatId, messageId, ""].join(":");
  const [row] = await getDb()
    .select({ id: session.id, topic: session.chatTopic })
    .from(link)
    .innerJoin(session, eq(session.chatLinkId, link.id))
    .innerJoin(receipt, eq(receipt.key, sql`${prefix}::text || ${session.id}`))
    .where(and(eq(link.appId, appId), eq(link.sender, sender), eq(link.active, true), eq(receipt.appId, appId)))
    .limit(1);
  if (!row?.topic?.startsWith(chatId + ":")) return;
  const thread = Number(row.topic.split(":")[1]);
  if (!Number.isSafeInteger(thread) || thread < 0) return;
  return { sessionId: row.id, threadId: thread || undefined };
}

/** Open a private channel on the existing sync transcript, scoped to one verified link and topic.
* @param p Signed-in account.
* @param linkId Verified chat account binding.
* @param topic Transport-specific chat and topic key.
* @returns Operations on this thread only.
*/
export async function openThread(p: Principal, linkId: string, topic: string) {
  const s = schema.syncSession;
  const row = await getDb().query.syncSession.findFirst({
    where: and(eq(s.userId, p.user.id), eq(s.chatLinkId, linkId), eq(s.chatTopic, topic)),
  });
  const id = row?.id ?? randomUUID();
  if (!row) {
    await upsertSession(p, { info: create(SessionInfoSchema, { id }), promptBundleVersion: "" }, [], { linkId, topic });
  }
  return {
    id,
    row,
    title: row ? sessionView(row).info.title : "",
    async rename(title: string) {
      await upsertSession(p, { info: create(SessionInfoSchema, { id, title }), promptBundleVersion: "" }, ["info.title"], { linkId, topic });
    },
    async read(end = row?.lastSeq ?? 0): Promise<Message[]> {
      if (!end) return [];
      const { entries } = await getSessionTranscript(p, id, end - CHAT_CONTEXT_ENTRIES, Math.min(end, CHAT_CONTEXT_ENTRIES), "", linkId);
      return entries.map((entry) => JSON.parse(decryptSecret(entry.entryJson, id + entry.uuid)).message);
    },
    async fork(destination: string, through = row?.lastSeq ?? 0) {
      const branch = await openThread(p, linkId, destination);
      if (branch.row) throw new Error("Topic already exists");
      try {
        let offset = 0;
        while (offset < through) {
          const { entries } = await getSessionTranscript(p, id, offset, Math.min(100, through - offset), "", linkId);
          if (!entries.length) throw new Error("Missing transcript entries");
          const copies = entries.map((entry) => {
            const original = JSON.parse(decryptSecret(entry.entryJson, id + entry.uuid));
            // Delivery IDs belong to the source topic only.
            const data = JSON.stringify({ ...original, deliveryIds: undefined });
            return { ...entry, entryJson: encryptSecret(data, branch.id + entry.uuid) };
          });
          await appendSessionEvents(p, branch.id, copies, linkId);
          offset = entries.at(-1)!.seq;
        }
        await branch.settings({ chatModel: row?.chatModel, chatEffort: row?.chatEffort });
        return branch;
      } catch (error) {
        await branch.reset();
        throw error;
      }
    },
    async versions(seq: number) {
      const { entries: [entry] } = await getSessionTranscript(p, id, seq - 1, 1, "", linkId);
      if (!entry || entry.seq !== seq || entry.type !== "assistant") throw new Error("Unknown answer");
      const data = JSON.parse(decryptSecret(entry.entryJson, id + entry.uuid));
      const versions: AnswerVersion[] = data.versions ?? [{ answer: data.message.content, operations: [], sensitive: true }];
      const selected: number = data.selected ?? 0;
      const ids: number[] = data.deliveryIds ?? [];
      return {
        versions, selected, ids, page: Number(data.page ?? 0),
        async save(index: number, deliveryIds: number[], page = 0) {
          const active = versions[index];
          if (!active) throw new Error("Invalid version");
          const json = JSON.stringify({ ...data, versions, selected: index, deliveryIds, page, message: { ...data.message, content: active.answer } });
          const table = schema.syncSessionEntry;
          const changed = await getDb().update(table).set({ entryJson: encryptSecret(json, id + entry.uuid) })
            .where(and(eq(table.sessionId, id), eq(table.seq, seq), eq(table.entryJson, entry.entryJson)))
            .returning({ seq: table.seq });
          if (!changed.length) throw new Error("Answer changed");
        },
      };
    },
    async append(question: string, answer: string) {
      const parent = randomUUID();
      return appendSessionEvents(
        p,
        id,
        [question, answer].map((content, index) => {
          const uuid = index ? randomUUID() : parent;
          const type = index ? "assistant" : "user";
          const timestamp = new Date().toISOString();
          const entry = { type, uuid, parentUuid: index ? parent : "", timestamp, agentId: "" };
          const json = JSON.stringify({ ...entry, message: { role: type, content } });
          return { ...entry, entryJson: encryptSecret(json, id + uuid) };
        }),
        linkId,
      );
    },
    async resolveModel(main: string | undefined) {
      if (row?.chatModel) return row.chatModel;
      // Only a new private topic inherits All. Existing unconfigured topics keep the server default.
      const chat = topic.match(/^(\d+):[1-9]\d*$/)?.[1];
      if (!chat || row?.lastSeq) return main;
      const root = await getDb().query.syncSession.findFirst({
        columns: { chatModel: true },
        where: and(eq(s.userId, p.user.id), eq(s.chatLinkId, linkId), eq(s.chatTopic, chat + ":0")),
      });
      const model = root?.chatModel || main;
      if (model) await this.settings({ chatModel: model });
      return model;
    },
    async settings(values: { chatModel?: string | null; chatEffort?: string | null; chatSchedule?: string | null; chatNext?: Date | null }) {
      await getDb()
        .update(s)
        .set(values)
        .where(and(eq(s.id, id), eq(s.chatLinkId, linkId)));
    },
    async reset() {
      await deleteSession(p, id, linkId);
    },
  };
}
