import { eq } from "drizzle-orm";
import { getDb, schema } from "../db/index.ts";
import type { Message } from "../gateway/types.ts";
import type { Principal } from "../services/devices.ts";
import { prepareMessages, runMessages } from "../services/gateway.ts";
import { getPromptBundle } from "../services/prompts.ts";
import type { Bot } from "./telegram.ts";

const TOPIC_TITLE_LIMIT = 80;
const TOPIC_TITLE_TIMEOUT = 30000;

type Target = { chat_id: number; message_thread_id: number };

function key(appId: string, target: Target) {
  return [appId, "auto-title", target.chat_id, target.message_thread_id].join(":");
}

/** Match the desktop provisional title, keeping the first line and whole Unicode characters. */
export function provisionalTitle(text: string) {
  const chars = Array.from(text.trim().split("\n", 1)[0]!.trim());
  return chars.length <= TOPIC_TITLE_LIMIT ? chars.join("") : chars.slice(0, TOPIC_TITLE_LIMIT).join("").trimEnd() + "…";
}

/** Keep the fork suffix inside Telegram's 128-character topic limit. */
export function forkTitle(title: string) {
  const suffix = " (fork)";
  return Array.from(title.trim()).slice(0, 128 - suffix.length).join("").trimEnd() + suffix;
}

/** Only Telegram's implicit topics and explicitly unnamed bot-created topics opt in to automatic naming. */
export const topics = {
  async enable(appId: string, target: Target) {
    await getDb().insert(schema.chatReceipt).values({ appId, key: key(appId, target) }).onConflictDoNothing();
  },
  async disable(appId: string, target: Target) {
    const table = schema.chatReceipt;
    const rows = await getDb().delete(table).where(eq(table.key, key(appId, target))).returning({ key: table.key });
    return rows.length > 0;
  },
  async start(bot: Bot, appId: string, target: Target, text: string, signal: AbortSignal, rename?: (title: string) => Promise<void>) {
    const pending = await getDb().query.chatReceipt.findFirst({ where: eq(schema.chatReceipt.key, key(appId, target)) });
    if (!pending) return false;
    const name = provisionalTitle(text);
    if (name) {
      try {
        await bot.call("editForumTopic", { ...target, name }, AbortSignal.any([signal, AbortSignal.timeout(2500)]));
        await rename?.(name);
      } catch {
        // A rejected provisional name must not block the answer or the final title.
        signal.throwIfAborted();
      }
    }
    return true;
  },
  async finish(bot: Bot, appId: string, target: Target, p: Principal, model: string, history: Message[], signal: AbortSignal, rename?: (title: string) => Promise<void>) {
    const cancel = AbortSignal.any([signal, AbortSignal.timeout(TOPIC_TITLE_TIMEOUT)]);
    try {
      const bundle = await getPromptBundle(p.user, model);
      const conversation = history.slice(-6).map(({ role, content }) =>
        (role === "user" ? "User: " : "Assistant: ") + Array.from(String(content)).slice(0, 600).join(""),
      ).join("\n\n");
      const request = await prepareMessages(p, {
        model,
        stream: true,
        max_tokens: 200,
        metadata: { request_class: "auxiliary", prompt_bundle_version: bundle.version },
        system: [{ type: "text", text: bundle.title.instruction }],
        messages: [{ role: "user", content: "<conversation>\n" + conversation + "\n</conversation>" }],
      });
      let text = "";
      for await (const event of runMessages(request, p, cancel)) {
        if (event.event === "error") return;
        const delta = event.data.delta as { type?: string; text?: string } | undefined;
        if (delta?.type === "text_delta") text += delta.text ?? "";
      }
      const name = provisionalTitle(text).replace(/^[#*>\s-]*(?:title:\s*)?/i, "").replace(/^["'`*_“«]+|["'`*_”».!?。！？]+$/gu, "").trim();
      // A manual rename during inference revokes the pending edit.
      if (!name || cancel.aborted || !(await topics.disable(appId, target))) return;
      await bot.call("editForumTopic", { ...target, name }, cancel);
      await rename?.(name);
    } catch {
      if (!signal.aborted) console.warn("[chat apps] Keeping provisional Telegram topic title");
    }
  },
};
