import { randomInt } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { and, eq, lte } from "drizzle-orm";
import { describeReaction } from "../../../shared/reactions.ts";
import { getDb, schema } from "../db/index.ts";
import { config } from "../env.ts";
import { Mutex } from "../lib/async.ts";
import { decryptSecret, encryptSecret } from "../lib/crypto.ts";
import { ApiError } from "../lib/errors.ts";
import { getBranding } from "../services/branding.ts";
import { listModelsForUser, resolveModelForUser } from "../services/models.ts";
import { usageReport } from "../services/usage.ts";
import { identity, type Connection } from "./identity.ts";
import { commands, translate } from "./locale.ts";
import { media } from "./media.ts";
import { fitsWidget, protect, render, rich } from "./render.ts";
import { createSignInCard } from "./signin.ts";
import { runTurn, listSkills } from "./runtime.ts";
import { openThread } from "./session.ts";
import type { Bot, Telegram } from "./telegram.ts";

const queues = new Map<string, { mutex: Mutex; count: number }>();
const generating = new Map<string, { controller: AbortController; draft: number }>();
const inline = new Map<string, AbortController>();
const albums = new Map<string, Telegram.Message[]>();
const groups = new Map<string, { text: string[]; expires: number }>();
const CHAT_MAX_PENDING = 8;

const methods = {
  async inline(app: Connection, bot: Bot, query: NonNullable<Telegram.Update["inline_query"]>, signal: AbortSignal) {
    const sender = String(query.from.id);
    const key = app.id + ":" + sender;
    inline.get(key)?.abort();
    const current = new AbortController();
    inline.set(key, current);
    const cancel = AbortSignal.any([signal, current.signal, AbortSignal.timeout(8000)]);
    const respond = (results: unknown[]) => bot.call("answerInlineQuery", { inline_query_id: query.id, results, is_personal: true, cache_time: 0 });
    try {
      if (app.groupIds.length || !query.query.trim()) return await respond([]);
      await delay(650, undefined, { signal: cancel });
      const auth = await identity.resolve(app, sender);
      if (!auth) return await respond([]);
      const { slots } = await listModelsForUser(auth.principal.user);
      const answer = await runTurn(auth.principal, {
        model: slots.small || slots.main!,
        locale: auth.locale,
        private: false,
        history: [],
        input: [{ type: "text", text: query.query }],
        signal: cancel,
        progress: async () => undefined,
      });
      if (await protect(auth.principal, answer.answer, slots.classifier || slots.small || slots.main, cancel)) return await respond([]);
      return await respond([
        { type: "article", id: "answer", title: answer.answer.slice(0, 100), input_message_content: { message_text: answer.answer.slice(0, 4000) } },
      ]);
    } catch {
      if (!current.signal.aborted) await respond([]);
      return false;
    } finally {
      if (inline.get(key) === current) inline.delete(key);
    }
  },
  async message(app: Connection, bot: Bot, m: Telegram.Message, sender: string, key: string, signal: AbortSignal, callback?: string, batch = [m]) {
    const direct = m.chat.type === "private" && !m.guest_query_id;
    const target = { chat_id: m.chat.id, message_thread_id: m.message_thread_id };
    let text = m.text ?? m.caption ?? "";
    let t = translate(m.from?.language_code);
    const say = async (body: string, reply_markup?: unknown) => {
      if (m.guest_query_id) {
        await bot.call("answerGuestQuery", {
          guest_query_id: m.guest_query_id,
          result: {
            type: "article",
            id: "reply",
            title: "Harness",
            input_message_content: { message_text: body.slice(0, 4000) },
            reply_markup,
          },
        });
        return;
      }
      await bot.call("sendMessage", {
        ...target,
        text: body.slice(0, 4096),
        reply_markup,
        protect_content: true,
        ...(!direct && { reply_parameters: { message_id: m.message_id } }),
        ...(!direct && /^\/ask\b/.test(text) && { ephemeral_message_parameters: { receiver_user_id: Number(sender) } }),
      });
    };
    const goPrivate = () => say(t("private"), { inline_keyboard: [[{ text: t("open"), url: "https://t.me/" + app.username }]] });
    try {
      if (!direct && app.groupIds.length && !app.groupIds.includes(String(m.chat.id))) return await say(t("denied"));
      if (direct && (text === "/logout" || callback === "forget")) {
        if (callback === "forget") await identity.forget(app, sender);
        else await identity.logout(app, sender);
        return await say(t("logout"));
      }
      const start = direct && /^\/start ([a-f0-9]{48})$/.exec(text);
      if (start) {
        const original = await identity.finish(app, sender, start[1]!);
        if (!original) return await say(t("denied"));
        m = original;
        batch = [m];
        text = m.text ?? m.caption ?? "";
      }
      const auth = await identity.resolve(app, sender);
      if (!auth) {
        if (!direct) return await goPrivate();
        const url = identity.start(app, sender, m);
        const keyboard = { inline_keyboard: [[{ text: t("signIn"), url }]] };
        const card = await createSignInCard(await getBranding(), m.from?.language_code);
        if (fitsWidget(card.html)) {
          try {
            await bot.call("sendWidget", {
              ...target,
              width: 320,
              protect_content: true,
              html: card.html,
              caption: card.caption,
              reply_markup: keyboard,
            });
            return;
          } catch (error) {
            // Older Bot API servers may reject the widget. Never resend on uncertain delivery.
            if (!(error instanceof ApiError) || (error.upstreamStatus !== 400 && error.upstreamStatus !== 404)) throw error;
          }
        }
        try {
          await bot.upload(
            { ...target, caption: card.caption, reply_markup: keyboard, protect_content: true },
            "photo",
            await card.photo(),
            "harness.png",
            "image/png",
          );
          return;
        } catch (error) {
          // A chat can restrict media even when it accepts text messages.
          if (!(error instanceof ApiError) || error.upstreamStatus !== 400) throw error;
        }
        try {
          return await say(t("signInHint"), keyboard);
        } catch (error) {
          if (!(error instanceof ApiError) || error.upstreamStatus !== 400) throw error;
          // Private intranet URLs can be usable in the browser even when Telegram disallows them on buttons.
          await bot.call("sendMessage", {
            ...target,
            text: t("signIn") + "\n" + url,
            link_preview_options: { is_disabled: true },
            protect_content: true,
          });
          return;
        }
      }
      const { principal: p, link, locale } = auth;
      t = translate(locale);
      const [command, ...words] = text.trim().split(/\s+/);
      const args = words.join(" ");
      const cmd = command?.split("@")[0]?.toLowerCase();
      if (cmd === "/start") return await say(t("ready"));
      if (cmd === "/help")
        return await say(
          t("help") +
            "\n" +
            commands(locale, !!app.parentId)
              .map((c) => "/" + c.command + " — " + c.description)
              .join("\n"),
        );
      if (!direct && cmd?.startsWith("/") && !["/ask", "/summarize", "/explain", "/translate", "/factcheck", "/search"].includes(cmd))
        return await goPrivate();
      if (cmd === "/account") return await say(p.user.email);
      if (cmd === "/forget") return await say(t("forget"), { inline_keyboard: [[{ text: t("confirm"), callback_data: "forget" }]] });
      if (cmd === "/mybot" && !app.parentId)
        return await say(t("personal"), {
          keyboard: [[{ text: t("personal"), request_managed_bot: { request_id: 1 } }]],
          resize_keyboard: true,
          one_time_keyboard: true,
        });
      if (cmd === "/skills") return await say((await listSkills(p)).join("\n") || t("empty"));
      if (cmd === "/usage") return await say(JSON.stringify((await usageReport({}, p.user.id)).totals, undefined, 2));
      if (cmd === "/voice") {
        if (!(await media.voice(p))) return await say(t("unavailable"));
        await getDb().update(schema.chatLink).set({ voice: !link.voice }).where(eq(schema.chatLink.id, link.id));
        return await say(t("voice") + (link.voice ? " ○" : " ✓"));
      }
      if (cmd === "/ping") {
        if (words.length < 2) return await say(t("ping"));
        const name = words.shift()!.replace(/^@/, "");
        const user = await getDb().query.user.findFirst({ where: eq(schema.user.username, name) });
        const receiver =
          user &&
          (await getDb().query.chatLink.findFirst({
            where: and(eq(schema.chatLink.active, true), eq(schema.chatLink.userId, user.id), eq(schema.chatLink.appId, app.id)),
          }));
        if (!receiver || !(await identity.resolve(app, receiver.sender))) return await say(t("unavailable"));
        await bot.call("sendMessage", {
          chat_id: receiver.sender,
          text: p.user.name + " · " + p.user.email + "\n" + words.join(" "),
          protect_content: true,
        });
        return await say(t("sent"));
      }
      if (cmd === "/rename" && m.message_thread_id && args) {
        await bot.call("editForumTopic", { ...target, name: args.slice(0, 128) });
        return await say("✓");
      }
      const topic = (m.guest_query_id ? "guest:" : !direct && cmd === "/ask" ? "private:" : "") + m.chat.id + ":" + (m.message_thread_id ?? 0);
      const session = await openThread(p, link.id, topic);
      if (cmd === "/reset") {
        await session.reset();
        return await say(t("reset"));
      }
      if (cmd === "/schedule") {
        if (args === "off") {
          await session.settings({ chatSchedule: null, chatNext: null });
          return await say("✓");
        }
        const minutes = Number(words.shift());
        if (!Number.isInteger(minutes) || minutes < 5 || minutes > 43200 || !words.length) return await say(t("schedule"));
        await session.settings({ chatSchedule: encryptSecret(args, session.id), chatNext: new Date(Date.now() + minutes * 60000) });
        return await say("✓ " + args);
      }
      const [action, value, sessionId] = callback?.split(":") ?? [];
      const seq = Number(value);
      if (action === "copy") return await say(t("copy"));
      if (
        ["retry", "fork", "voice"].includes(action ?? "") &&
        (sessionId !== session.id || !Number.isSafeInteger(seq) || seq % 2 !== 0 || seq < 2 || seq > (session.row?.lastSeq ?? 0))
      )
        return await say(t("denied"));
      let history = await session.read(action && ["retry", "fork", "voice"].includes(action) ? seq : undefined);
      if (action === "voice") return await media.speak(p, bot, app.id, target, session.id + ":" + seq, String(history.at(-1)?.content), signal);
      if (cmd === "/new" || cmd === "/fork" || action === "fork") {
        const name = (args || t(action === "fork" || cmd === "/fork" ? "fork" : "new")).slice(0, 128);
        const created = await bot.call<{ message_thread_id: number }>("createForumTopic", { chat_id: m.chat.id, name });
        const id = created.message_thread_id;
        if (action === "fork" || cmd === "/fork") {
          await session.fork(m.chat.id + ":" + id, action === "fork" ? seq : undefined);
        }
        return await say(name, { inline_keyboard: [[{ text: t("open"), url: "https://t.me/" + app.username + "/" + id }]] });
      }
      if (cmd === "/retry" || action === "retry") {
        if (history.length < 2) return await say(t("empty"));
        text = String(history.at(-2)?.content);
        history = history.slice(0, -2);
      }
      const { slots, models } = await listModelsForUser(p.user);
      let model = session.row?.chatModel || slots.main;
      if (!model) return await say(t("unavailable"));
      if (cmd === "/model" || action === "model") {
        if (action === "model") {
          const chosen = models[Number(value)];
          if (!chosen) return await say(t("unavailable"));
          await session.settings({ chatModel: String(chosen.id), chatEffort: null });
          return await say("✓ " + chosen.display_name);
        }
        return await say(t("model"), {
          inline_keyboard: models
            .slice(0, 80)
            .map((entry, i) => [{ text: (entry.id === model ? "✓ " : "") + entry.display_name, callback_data: "model:" + i }]),
        });
      }
      if (cmd === "/effort" || action === "effort") {
        const levels = (await resolveModelForUser(model, p.user)).capabilities.effort;
        if (!levels.length) return await say(t("unavailable"));
        if (value && levels.some((level) => level === value)) {
          await session.settings({ chatEffort: value });
          return await say("✓ " + value);
        }
        return await say(t("effort"), { inline_keyboard: [levels.map((level) => ({ text: level, callback_data: "effort:" + level }))] });
      }
      const controller = new AbortController();
      const draft = randomInt(1, 2147483647);
      generating.set(key, { controller, draft });
      const cancel = AbortSignal.any([signal, controller.signal]);
      if (cmd === "/image" && slots.image && args) return await media.image(p, bot, target, slots.image, args, cancel);
      const { input, files, transcript } = await media.input(p, bot, batch, cancel);
      text = [text, transcript].filter(Boolean).join("\n") || t("help");
      if (input.some((b) => b.type === "image") && !(await resolveModelForUser(model, p.user)).capabilities.images) {
        const vision = models.find((entry) => (entry.capabilities as { images: boolean }).images);
        if (vision) model = String(vision.id);
      }
      if (cmd === "/compact") text = "Summarize this conversation for future turns in " + locale;
      input.unshift({ type: "text", text });
      let last = 0;
      let drafts = direct;
      const progress = async (body: string, tools: string[]) => {
        if (!drafts || Date.now() - last < 1000) return;
        last = Date.now();
        try {
          await bot.call(
            "sendRichMessageDraft",
            {
              ...target,
              draft_id: draft,
              can_stop: true,
              rich_message: body || tools.length ? rich(body.slice(-3000), tools, locale) : { blocks: [{ type: "thinking", text: t("progress") }] },
            },
            cancel,
          );
        } catch {
          cancel.throwIfAborted();
          drafts = false;
          await bot.call("sendChatAction", { ...target, action: "typing" }, cancel);
        }
      };
      await progress("", []);
      const shared = groups.get(app.id + ":" + m.chat.id + ":" + (m.message_thread_id ?? 0));
      const quote = [
        m.quote?.text,
        m.reply_to_message?.text,
        m.reply_to_message?.caption,
        shared && shared.expires > Date.now() ? shared.text.join("\n") : "",
      ]
        .filter(Boolean)
        .join("\n");
      const result = await runTurn(p, {
        model,
        effort: session.row?.chatEffort ?? undefined,
        locale,
        private: direct,
        input,
        files,
        history,
        quote,
        signal: cancel,
        progress,
      });
      const sensitive = await protect(p, result.answer, slots.classifier || slots.small || slots.main, cancel);
      cancel.throwIfAborted();
      if (!direct && sensitive) return await goPrivate();
      if (cmd === "/compact") await session.reset();
      const active = cmd === "/compact" ? await openThread(p, link.id, topic) : session;
      const { lastSeq } = await active.append(text, result.answer);
      if (m.guest_query_id || cmd === "/ask") return await say(result.answer);
      const voice = direct && !!(await media.voice(p));
      const body = await render(bot, p, {
        target: direct ? target : { ...target, reply_parameters: { message_id: m.message_id } },
        locale,
        ...result,
        seq: lastSeq,
        sessionId: active.id,
        private: direct,
        sensitive,
        voice,
      });
      if (voice && link.voice) await media.speak(p, bot, app.id, target, active.id + ":" + lastSeq, body, cancel);
    } catch (error) {
      if (signal.aborted) return;
      if (generating.get(key)?.controller.signal.aborted) return await say(t("stopped"));
      return await say(t(error instanceof ApiError && error.type === "permission" ? "denied" : "failed"));
    } finally {
      generating.delete(key);
    }
  },
};

/** Dispatch Telegram updates without blocking the receiver while the agent streams. */
export async function receive(app: Connection, bot: Bot, update: Telegram.Update, signal: AbortSignal) {
  if (update.inline_query) {
    void methods.inline(app, bot, update.inline_query, signal).catch(() => console.warn("[chat apps] inline query expired"));
    return;
  }
  if (update.widget_query) {
    await bot.call("answerWidgetQuery", { widget_query_id: update.widget_query.id, data: "{}" });
    return;
  }
  const stopped = update.stopped_message_generation;
  if (stopped) {
    for (const [key, run] of generating)
      if (key.startsWith(app.id + ":" + stopped.chat.id + ":") && run.draft === stopped.draft_id) run.controller.abort();
    return;
  }
  const cb = update.callback_query;
  if (cb) await bot.call("answerCallbackQuery", { callback_query_id: cb.id });
  const reaction = update.message_reaction;
  const from = cb?.from ?? reaction?.user ?? update.guest_message?.from ?? update.message?.from;
  const m = cb?.message
    ? { ...cb.message, text: "", caption: "", from }
    : reaction
      ? ({
          chat: reaction.chat,
          message_id: reaction.message_id,
          from,
          text: describeReaction(reaction.new_reaction[0]?.emoji ?? "", String(reaction.message_id)),
        } as Telegram.Message)
      : (update.guest_message ?? update.message);
  if (!m || !from || signal.aborted) return;
  const sender = String(from.id);
  const address = app.id + ":" + m.chat.id + ":" + (m.message_thread_id ?? 0);
  const key = address + ":" + sender;
  if (m.chat.type !== "private" && !m.guest_query_id && !cb) {
    const body = m.text ?? m.caption ?? "";
    if (!from.is_bot && body === "/context on") {
      const admin = await bot.call<{ status: string }>("getChatMember", { chat_id: m.chat.id, user_id: from.id });
      if (
        ["creator", "administrator"].includes(admin.status) &&
        (await identity.resolve(app, sender)) &&
        (!app.groupIds.length || app.groupIds.includes(String(m.chat.id)))
      ) {
        groups.set(address, { text: [], expires: Date.now() + 3600000 });
        await bot.call("sendMessage", { chat_id: m.chat.id, text: "✓ /context on · 1h" });
      }
      return;
    }
    if (body === "/context off") {
      if (!from.is_bot) {
        const admin = await bot.call<{ status: string }>("getChatMember", { chat_id: m.chat.id, user_id: from.id });
        if (["creator", "administrator"].includes(admin.status)) groups.delete(address);
      }
      return;
    }
    const addressed =
      body.toLowerCase().includes("@" + app.username.toLowerCase()) ||
      m.reply_to_message?.from?.id === Number(app.id) ||
      /^\/(ask|translate|summarize|factcheck|explain)\b/.test(body);
    if (!addressed || from.is_bot) {
      const shared = groups.get(address);
      if (shared && shared.expires <= Date.now()) groups.delete(address);
      if (shared && shared.expires > Date.now() && body) shared.text = [...shared.text.slice(-19), body.slice(0, 1000)];
      return;
    }
  }
  if (from.is_bot || (!cb && !m.text && !m.caption && !m.photo && !m.document && !m.voice && !m.audio && !m.video && !m.video_note)) return;
  if (m.text?.split("@")[0] === "/stop") {
    generating.get(key)?.controller.abort();
    return;
  }
  let batch = [m];
  if (m.media_group_id) {
    const album = key + ":" + m.media_group_id;
    const pending = albums.get(album);
    if (pending) {
      pending.push(m);
      return;
    }
    albums.set(album, batch);
    await delay(500);
    albums.delete(album);
  }
  const queue = queues.get(key) ?? { mutex: new Mutex(), count: 0 };
  if (queue.count >= CHAT_MAX_PENDING) throw new ApiError("rate_limit", "Busy");
  queues.set(key, queue);
  queue.count++;
  async function process() {
    try {
      await queue.mutex.run(async () => {
        if (!signal.aborted) await methods.message(app, bot, batch.find((item) => item.caption) ?? batch[0]!, sender, key, signal, cb?.data, batch);
      });
    } catch {
      console.warn("[chat apps] Telegram delivery failed");
    } finally {
      if (!--queue.count) queues.delete(key);
    }
  }
  void process();
}

/** Claim due private checks atomically before submitting them to the same restricted runtime. */
export async function runSchedules(app: Connection, bot: Bot, signal: AbortSignal) {
  const s = schema.syncSession;
  const link = schema.chatLink;
  const due = await getDb()
    .select({ row: s, sender: link.sender })
    .from(s)
    .innerJoin(link, eq(s.chatLinkId, link.id))
    .where(and(eq(link.appId, app.id), eq(link.active, true), lte(s.chatNext, new Date())));
  for (const { row, sender } of due) {
    if (!row.chatSchedule || !row.chatNext || !row.chatTopic?.startsWith(sender + ":")) continue;
    const [minutes, ...words] = decryptSecret(row.chatSchedule, row.id).split(" ");
    const next = new Date(Date.now() + Number(minutes) * 60000);
    const claimed = await getDb()
      .update(s)
      .set({ chatNext: next })
      .where(and(eq(s.id, row.id), eq(s.chatNext, row.chatNext)))
      .returning({ id: s.id });
    if (!claimed.length) continue;
    await receive(
      app,
      bot,
      {
        update_id: 0,
        message: {
          message_id: 0,
          chat: { id: Number(sender), type: "private" },
          from: { id: Number(sender) },
          message_thread_id: Number(row.chatTopic.split(":")[1]) || undefined,
          text: "⏱ " + words.join(" "),
        },
      },
      signal,
    );
  }
}
