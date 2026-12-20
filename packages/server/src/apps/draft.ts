import { ApiError } from "../lib/errors.ts";
import { rich } from "./render.ts";
import type { Operation } from "./runtime.ts";
import type { Bot } from "./telegram.ts";

const DRAFT_INTERVAL_MS = 250;
const DRAFT_TIMEOUT_MS = 2500;

/**
 * Stream a private turn with one Telegram request in flight and one replaceable snapshot.
 * @returns A non-blocking progress callback and a barrier before sending the permanent reply.
 */
export function createDraft(
  bot: Bot,
  target: { chat_id: number; message_thread_id?: number },
  id: number,
  thinking: string,
  signal: AbortSignal,
) {
  const fields = { ...target, draft_id: id };
  let pending: { body: string; tools: Operation[] } | undefined;
  let sending: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let next = 0;
  let stopped = false;
  let retryAt = 0;
  let plain = false;

  async function send(body: string, tools: Operation[]) {
    const text = body.split(/```(?:html|choices)/i, 1)[0]!.slice(-3000);
    const cancel = AbortSignal.any([signal, AbortSignal.timeout(DRAFT_TIMEOUT_MS)]);
    try {
      if (!plain) {
        try {
          await bot.call("sendRichMessageDraft", {
            ...fields,
            can_stop: true,
            rich_message: text || tools.length ? rich(text, tools) : { blocks: [{ type: "thinking", text: thinking }] },
          }, cancel);
          return;
        } catch (error) {
          // Partial Markdown or an older Bot API may reject a rich draft.
          if (!(error instanceof ApiError) || ![400, 404].includes(error.upstreamStatus ?? 0)) throw error;
          plain = true;
        }
      }
      await bot.call("sendMessageDraft", { ...fields, text: text || tools.at(-1)?.description || thinking }, cancel);
    } catch (error) {
      if (error instanceof ApiError && error.retryAfterMs) {
        retryAt = Date.now() + error.retryAfterMs;
        return;
      }
      // Preview failures must never prevent delivery of the final answer.
      stopped = true;
      if (!cancel.aborted) {
        await bot.call("sendChatAction", { ...target, action: "typing" }, cancel).catch(() => false);
      }
    }
  }

  function pump() {
    if (sending || timer || !pending || stopped || signal.aborted) return;
    const wait = Math.max(next, retryAt) - Date.now();
    if (wait > 0) {
      timer = setTimeout(() => {
        timer = undefined;
        pump();
      }, wait);
      return;
    }
    const { body, tools } = pending;
    pending = undefined;
    if (body) next = Date.now() + DRAFT_INTERVAL_MS;
    sending = send(body, tools).finally(() => {
      sending = undefined;
      pump();
    });
  }

  return {
    update(body: string, tools: Operation[]) {
      pending = { body, tools };
      pump();
    },
    async finish(flush = true) {
      const last = pending;
      pending = undefined;
      clearTimeout(timer);
      timer = undefined;
      await sending;
      if (flush && last && !stopped && !signal.aborted && retryAt <= Date.now()) {
        await send(last.body, last.tools);
      }
      stopped = true;
    },
  };
}
