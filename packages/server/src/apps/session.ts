import { randomUUID } from "node:crypto";
import { create } from "@bufbuild/protobuf";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "../db/index.ts";
import type { Message } from "../gateway/types.ts";
import { SessionInfoSchema } from "../gen/harness/agent/v1/agent_pb.ts";
import { decryptSecret, encryptSecret } from "../lib/crypto.ts";
import type { Principal } from "../services/devices.ts";
import { appendSessionEvents, deleteSession, getSessionTranscript, upsertSession } from "../services/sessions.ts";

const CHAT_CONTEXT_ENTRIES = 24;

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
    async read(): Promise<Message[]> {
      const { entries } = await getSessionTranscript(p, id, (row?.lastSeq ?? 0) - CHAT_CONTEXT_ENTRIES, CHAT_CONTEXT_ENTRIES, "", linkId);
      return entries.map(entry => JSON.parse(decryptSecret(entry.entryJson, id + entry.uuid)).message);
    },
    async append(question: string, answer: string) {
      const parent = randomUUID();
      await appendSessionEvents(p, id, [question, answer].map((content, index) => {
        const uuid = index ? randomUUID() : parent;
        const type = index ? "assistant" : "user";
        const timestamp = new Date().toISOString();
        const entry = { type, uuid, parentUuid: index ? parent : "", timestamp, agentId: "" };
        const json = JSON.stringify({ ...entry, message: { role: type, content } });
        return { ...entry, entryJson: encryptSecret(json, id + uuid) };
      }), linkId);
    },
    async reset() {
      await deleteSession(p, id, linkId);
    },
  };
}
