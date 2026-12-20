import { eq } from "drizzle-orm";
import { getDb, schema } from "../db/index.ts";
import type { ContentBlock } from "../gateway/types.ts";
import { generateForUser } from "../images/service.ts";
import type { Principal } from "../services/devices.ts";
import { listSpeechProviders, synthesizeForUser, transcribeForUser } from "../speech/service.ts";
import type { Bot, Telegram } from "./telegram.ts";

/** Server-side media handlers. Only configured server speech providers are eligible. */
export const media = {
  async input(p: Principal, bot: Bot, messages: Telegram.Message[], signal: AbortSignal) {
    const input: ContentBlock[] = [];
    const files: { name: string; data: string }[] = [];
    let transcript = "";
    let bytes = 0;
    for (const m of messages) {
      const file = m.photo?.at(-1) ?? m.document ?? m.voice ?? m.audio ?? m.video ?? m.video_note;
      if (!file) continue;
      const data = await bot.download(file, signal);
      bytes += data.length;
      if (bytes > 32 << 20) throw new Error("Attachment limit");
      const mime = file.mime_type || (m.photo ? "image/jpeg" : m.voice ? "audio/ogg" : m.video_note ? "video/mp4" : "");
      if (m.voice || m.audio || m.video_note || m.video || mime.startsWith("audio/")) {
        const { providers } = await listSpeechProviders(p.user, "stt");
        const provider = providers.find((v) => v.configured && v.input_mime_types.includes(mime));
        if (!provider) throw new Error("No server speech provider");
        transcript += (await transcribeForUser(p.user, { providerId: provider.id, audio: data, mimeType: mime, signal })).text;
      } else if (mime.startsWith("image/") || mime === "application/pdf") {
        input.push({
          type: mime === "application/pdf" ? "document" : "image",
          source: { type: "base64", media_type: mime, data: data.toString("base64") },
        });
      } else if (file.file_name) files.push({ name: file.file_name, data: data.toString("base64") });
    }
    return { input, files, transcript };
  },
  async image(p: Principal, bot: Bot, target: Record<string, unknown>, model: string, prompt: string, signal: AbortSignal, onDelivered?: (id: number) => Promise<void>) {
    const result = await generateForUser(p, { model, prompt, signal });
    for (const image of result.images) {
      const sent = await bot.upload({ ...target, protect_content: true }, "photo", image.data, "image.png", image.mediaType);
      await onDelivered?.(sent.message_id);
    }
  },
  async voice(p: Principal) {
    return (await listSpeechProviders(p.user, "tts")).providers.find((v) => v.configured)?.id;
  },
  async speak(p: Principal, bot: Bot, appId: string, target: Record<string, unknown>, id: string, text: string, signal: AbortSignal, onDelivered?: (id: number) => Promise<void>) {
    const providerId = await media.voice(p);
    if (!providerId) return;
    const key = appId + ":voice:" + id;
    const table = schema.chatReceipt;
    if (!(await getDb().insert(table).values({ key, appId }).onConflictDoNothing().returning()).length) return;
    const parts: Uint8Array[] = [];
    let mime = "";
    try {
      await bot.call("sendChatAction", { ...target, action: "record_voice" });
      for await (const part of await synthesizeForUser(p.user, { providerId, text, signal })) {
        if (part.mimeType) mime = part.mimeType;
        if (part.audio.length) parts.push(part.audio);
      }
    } catch (error) {
      await getDb().delete(table).where(eq(table.key, key));
      throw error;
    }
    const extension = mime.includes("ogg") ? "ogg" : mime.includes("wav") ? "wav" : "mp3";
    const sent = await bot.upload({ ...target, protect_content: true }, "voice", Buffer.concat(parts), "answer." + extension, mime);
    await onDelivered?.(sent.message_id);
  },
};
