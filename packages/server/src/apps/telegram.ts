import { createHmac } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { local } from "./local.ts";
import { config } from "../env.ts";
import { ApiError } from "../lib/errors.ts";
import { deriveKey } from "../lib/crypto.ts";

/** Bot API fields consumed at the transport boundary. */
export namespace Telegram {
  export type User = { id: number; username?: string; is_bot?: boolean; language_code?: string };
  export type File = { file_id: string; file_size?: number; file_name?: string; mime_type?: string };
  export type Message = {
    message_id: number;
    message_thread_id?: number;
    forum_topic_created?: { name: string; is_name_implicit?: boolean };
    forum_topic_edited?: { name?: string };
    chat: { id: number; type: string };
    from?: User;
    text?: string;
    caption?: string;
    guest_query_id?: string;
    reply_to_message?: Message;
    quote?: { text: string };
    photo?: File[];
    document?: File;
    voice?: File;
    audio?: File;
    video?: File;
    video_note?: File;
    media_group_id?: string;
    rich_message?: { blocks: unknown[] };
  };
  export type Update = {
    update_id: number;
    message?: Message;
    guest_message?: Message;
    callback_query?: { id: string; message?: Message; from: User; data?: string };
    managed_bot?: { user: User; bot: User };
    stopped_message_generation?: { chat: { id: number }; draft_id: number; user?: User };
    message_reaction?: { chat: { id: number; type: string }; user?: User; message_id: number; new_reaction: { emoji?: string }[] };
    widget_query?: { id: string; from: User };
  };
}

const TELEGRAM_CLOUD = "https://api.telegram.org";

const TELEGRAM_MAX_DOWNLOAD = 25 << 20;

/** Telegram HTTPS and loopback clients. Provider errors never contain the token URL. */
export class Bot {
  private readonly id: string;
  private get base() {
    return this.cloud ? TELEGRAM_CLOUD : local.current(this.id).origin;
  }
  constructor(
    private readonly token: string,
    readonly cloud: boolean,
  ) {
    if (!/^\d+:[\w-]{20,}$/.test(token)) throw new ApiError("invalid_request", "Invalid bot token");
    this.id = token.split(":")[0]!;
  }

  secret() {
    return createHmac("sha256", deriveKey("telegram-webhook")).update(this.token).digest("hex");
  }

  async call<T = boolean>(method: string, fields: Record<string, unknown> | FormData = {}, signal?: AbortSignal): Promise<T> {
    const timeout = AbortSignal.timeout(method === "getUpdates" ? 35000 : 15000);
    const multipart = fields instanceof FormData;
    try {
      const response = await fetch(this.base + "/bot" + this.token + "/" + method, {
        redirect: "error",
        method: "POST",
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        headers: multipart ? undefined : { "content-type": "application/json" },
        body: multipart ? fields : JSON.stringify(fields),
      });
      const data = (await response.json()) as { ok: boolean; result: T; description?: string; parameters?: { retry_after?: number } };
      if (data.ok) return data.result;
      if (method === "sendWidget") {
        // Never log arbitrary upstream descriptions, which can include the sign-in URL.
        const reason = data.description?.match(/^(?:Bad Request: )?((?:INPUT_MEDIA_WIDGET|WIDGET|BUTTON|MEDIA|CHAT|MESSAGE)_[A-Z_]{2,64})$/)?.[1];
        console.warn("[chat apps] Telegram rejected widget", response.status, reason ?? "unknown");
      }
      throw new ApiError("upstream", "Telegram rejected " + method, {
        upstreamStatus: response.status,
        retryAfterMs: (data.parameters?.retry_after ?? 0) * 1000,
      });
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError("upstream", "Telegram unavailable");
    }
  }

  async download(file: Telegram.File, signal: AbortSignal) {
    const limit = this.cloud ? 20 << 20 : TELEGRAM_MAX_DOWNLOAD;
    if ((file.file_size ?? 0) > limit) throw new ApiError("invalid_request", "Attachment too large");
    const { file_path: path } = await this.call<{ file_path: string }>("getFile", { file_id: file.file_id }, signal);
    if (!this.cloud && path.startsWith("/")) {
      const resolved = await realpath(path);
      if (!resolved.startsWith(local.current(this.id).directory + "/" + this.token + "/") || (await stat(resolved)).size > limit)
        throw new ApiError("invalid_request", "Invalid local attachment");
      return readFile(resolved, { signal });
    }
    if (!/^[\w./-]+$/.test(path) || path.includes("..")) throw new ApiError("invalid_request", "Invalid file path");
    const response = await fetch(this.base + "/file/bot" + this.token + "/" + path, { signal, redirect: "error" });
    if (!response.ok || !response.body) throw new ApiError("upstream", "Download failed");
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > limit) throw new ApiError("invalid_request", "Attachment too large");
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  async upload(target: Record<string, unknown>, kind: "photo" | "voice" | "document", bytes: Uint8Array, name: string, mime: string) {
    const form = new FormData();
    for (const [key, value] of Object.entries(target))
      if (value !== undefined) form.set(key, typeof value === "object" ? JSON.stringify(value) : String(value));
    form.set(kind, new Blob([new Uint8Array(bytes)], { type: mime }), name);
    return this.call<Telegram.Message>({ photo: "sendPhoto", voice: "sendVoice", document: "sendDocument" }[kind], form);
  }
}

/** Resolve a webhook origin separately from the sign-in URL. */
export function webhookUrl(cloud: boolean, id: string) {
  const base = cloud ? config().publicUrl : "http://127.0.0.1:" + (process.env.PORT || 3000);
  if (cloud && !base.startsWith("https://")) return undefined;
  return base + "/api/apps/telegram/" + id;
}
