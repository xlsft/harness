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
import { createDraft } from "./draft.ts";
import { protect, render, trySendWidget } from "./render.ts";
import { createSignInCard } from "./signin.ts";
import { runTurn, listSkills } from "./runtime.ts";
import { openThread, recordReply, resolveReply } from "./session.ts";
import { forkTitle, provisionalTitle, topics } from "./topic.ts";
import type { Bot, Telegram } from "./telegram.ts";

const queues = new Map<string, { mutex: Mutex; count: number }>();
const generating = new Map<string, { controller: AbortController; draft: number }>();
const albums = new Map<string, Telegram.Message[]>();
const groups = new Map<string, { text: string[]; expires: number }>();
const feedbackBySession = new Map<string, string[]>();
const CHAT_MAX_PENDING = 8;

const methods = {
  async message(app: Connection, bot: Bot, m: Telegram.Message, sender: string, key: string, signal: AbortSignal, query?: Telegram.Update["callback_query"], batch = [m], wakeSession?: string) {
    const callback = query?.data;
    const [action, value, sessionId, version, page] = callback?.split(":") ?? [];
    let restore: ((error: string) => Promise<string>) | undefined;
    let acknowledged = false;
    const acknowledge = async (text?: string) => {
      if (!query || acknowledged) return;
      acknowledged = true;
      try {
        await bot.call("answerCallbackQuery", { callback_query_id: query.id, text: text?.slice(0, 200) });
      } catch {
        // Expired callback acknowledgements must not cancel a valid edit.
        console.warn("[chat apps] Telegram callback expired");
      }
    };
    const direct = m.chat.type === "private" && !m.guest_query_id;
    const target = { chat_id: m.chat.id, message_thread_id: m.message_thread_id };
    let text = m.text ?? m.caption ?? "";
    let t = translate(m.from?.language_code);
    const say = async (body: string, reply_markup?: unknown) => {
      if (query) {
        if (!["model", "effort", "forget"].includes(action ?? "")) return acknowledge(body);
        return void await bot.call("editMessageText", {
          chat_id: m.chat.id, message_id: m.message_id, text: body.slice(0, 4096), reply_markup,
        });
      }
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
        target.message_thread_id = m.message_thread_id;
        batch = [m];
        text = m.text ?? m.caption ?? "";
      }
      const auth = await identity.resolve(app, sender);
      if (!auth && query) return await acknowledge(t("denied"));
      if (!auth && wakeSession) return;
      if (!auth) {
        if (!direct) return await goPrivate();
        const url = identity.start(app, sender, m);
        const keyboard = { inline_keyboard: [[{ text: t("signIn"), url }]] };
        const card = await createSignInCard(await getBranding(), m.from?.language_code);
        const fields = { ...target, caption: card.caption, reply_markup: keyboard, protect_content: true };
        if (await trySendWidget(bot, card.html, { ...fields, width: 320 })) return;
        try {
          await bot.upload(fields, "photo", await card.photo(), "harness.png", "image/png");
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
        await bot.call("editForumTopic", { ...target, name: Array.from(args).slice(0, 128).join("") });
        if (direct) {
          await topics.disable(app.id, { ...target, message_thread_id: m.message_thread_id });
          await (await openThread(p, link.id, m.chat.id + ":" + m.message_thread_id)).rename(Array.from(args).slice(0, 128).join(""));
        }
        return await say("✓");
      }
      const topic = (m.guest_query_id ? "guest:" : !direct && cmd === "/ask" ? "private:" : "") + m.chat.id + ":" + (m.message_thread_id ?? 0);
      const session = await openThread(p, link.id, topic);
      if (wakeSession && session.id !== wakeSession) return;
      const track = (id: string) => direct ? (messageId: number) => recordReply(app.id, m.chat.id, messageId, id) : undefined;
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
      const retry = direct && (action === "retry" || cmd === "/retry");
      const seq = retry && !query ? (session.row?.lastSeq ?? 0) : Number(value);
      if (query && !["retry", "fork", "voice", "v", "copy", "model", "effort"].includes(action ?? "")) return await acknowledge(t("denied"));
      if (action === "copy") return await say(t("copy"));
      if (
        ["retry", "fork", "voice", "v"].includes(action ?? "") &&
        (sessionId !== session.id || !Number.isSafeInteger(seq) || seq % 2 !== 0 || seq < 2 || seq > (session.row?.lastSeq ?? 0))
      )
        return await say(t("denied"));
      let history = await session.read(action && ["retry", "fork", "voice", "v"].includes(action) ? seq : undefined);
      if (retry && !seq) return await say(t("empty"));
      const record = retry || action === "v" ? await session.versions(seq) : undefined;
      const messageId = query ? m.message_id : record?.ids.at(-1);
      if (record && (!messageId || (record.ids.length && messageId !== record.ids.at(-1)))) return await say(t("unavailable"));
      if (action === "v" && record && messageId) {
        const index = Number(version);
        // Counters on previously sent answers still target the current version and page.
        if (index === record.selected && Number(page) === record.page) return await acknowledge();
        const selected = record.versions[index];
        if (!selected || !Number.isSafeInteger(index) || !Number.isSafeInteger(Number(page))) return await acknowledge(t("denied"));
        await render(bot, p, {
          ...selected, target, locale, sessionId: session.id, seq, private: true, voice: !!(await media.voice(p)),
          edit: { messageId, index, count: record.versions.length, page: Number(page) },
        });
        await record.save(index, [messageId], Number(page));
        return;
      }
      if (action === "voice" || retry) await acknowledge(retry ? t("progress") : undefined);
      if (action === "voice") return await media.speak(p, bot, app.id, target, session.id + ":" + seq, String(history.at(-1)?.content), signal, track(session.id));
      if (cmd === "/new" || cmd === "/fork" || action === "fork") {
        const fork = action === "fork" || cmd === "/fork";
        const source = session.title || provisionalTitle(String((await session.read(2))[0]?.content ?? "")) || t("new");
        const name = fork ? forkTitle(source) : Array.from(args || t("new")).slice(0, 128).join("");
        const created = await bot.call<{ message_thread_id: number }>("createForumTopic", { chat_id: m.chat.id, name });
        const id = created.message_thread_id;
        if (fork) {
          const branch = await session.fork(m.chat.id + ":" + id, action === "fork" ? seq : undefined);
          await branch.rename(name);
        } else if (direct) {
          const next = await openThread(p, link.id, m.chat.id + ":" + id);
          await next.resolveModel((await listModelsForUser(p.user)).slots.main);
          await next.rename(name);
          if (!args) await topics.enable(app.id, { chat_id: m.chat.id, message_thread_id: id });
        }
        return await say(name, { inline_keyboard: [[{ text: t("open"), url: "https://t.me/" + app.username + "/" + id }]] });
      }
      if (cmd === "/retry" || action === "retry") {
        if (history.length < 2) return await say(t("empty"));
        text = String(history.at(-2)?.content);
        history = history.slice(0, -2);
      }
      const { slots, models } = await listModelsForUser(p.user);
      let model = await session.resolveModel(slots.main);
      if (!model) return await say(t("unavailable"));
      if (cmd === "/model" || action === "model") {
        if (action === "model") {
          const chosen = models[Number(value)];
          if (!chosen) return await say(t("unavailable"));
          await session.settings({ chatModel: String(chosen.id), chatEffort: null });
          model = String(chosen.id);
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

        }
        const selected = value || session.row?.chatEffort;
        return await say(t("effort"), { inline_keyboard: [levels.map((level) => ({
          text: (selected === level ? "✓ " : "") + level, callback_data: "effort:" + level,
        }))] });
      }
      if (retry && record && messageId) {
        const previous = record.versions[record.selected]!;
        const voice = !!(await media.voice(p));
        await bot.call("editMessageText", { chat_id: m.chat.id, message_id: messageId, text: t("progress") });
        restore = (error) => render(bot, p, {
          ...previous, target, locale, sessionId: session.id, seq, private: true, voice,
          edit: { messageId, index: record.selected, count: record.versions.length, error },
        });
      }
      const controller = new AbortController();
      const draft = randomInt(1, 2147483647);
      generating.set(key, { controller, draft });
      const cancel = AbortSignal.any([signal, controller.signal]);
      const destination = direct && m.message_thread_id && !session.row?.lastSeq && !action && cmd !== "/compact"
        ? { chat_id: m.chat.id, message_thread_id: m.message_thread_id } : undefined;
      const prompt = cmd === "/image" ? args : text;
      const naming = destination && await topics.start(bot, app.id, destination, prompt, cancel, session.rename);
      if (cmd === "/image" && slots.image && args) {
        await media.image(p, bot, target, slots.image, args, cancel, track(session.id));
        if (destination && naming) void topics.finish(bot, app.id, destination, p, slots.title || slots.small || model, [
          { role: "user", content: prompt },
        ], signal, session.rename);
        return;
      }
      const { input, files, transcript } = await media.input(p, bot, batch, cancel);
      if (destination && naming && !prompt && transcript) await topics.start(bot, app.id, destination, transcript, cancel, session.rename);
      text = [text, transcript].filter(Boolean).join("\n") || t("help");
      if (input.some((b) => b.type === "image") && !(await resolveModelForUser(model, p.user)).capabilities.images) {
        const vision = models.find((entry) => (entry.capabilities as { images: boolean }).images);
        if (vision) model = String(vision.id);
      }
      if (cmd === "/compact") text = "Summarize this conversation for future turns in " + locale;
      input.unshift({ type: "text", text });
      const shared = groups.get(app.id + ":" + m.chat.id + ":" + (m.message_thread_id ?? 0));
      let consumed = 0;
      let reactionNote = "";
      const quote = [
        m.quote?.text,
        m.reply_to_message?.text,
        m.reply_to_message?.caption,
        shared && shared.expires > Date.now() ? shared.text.join("\n") : "",
      ]
        .filter(Boolean)
        .join("\n");
      const preview = direct && !retry ? createDraft(bot, target, draft, t("progress"), cancel) : undefined;
      let result;
      let sensitive;
      try {
        preview?.update("", []);
        result = await runTurn(p, {
          model,
          effort: session.row?.chatEffort ?? undefined,
          locale,
          private: direct,
          input,
          files,
          history,
          quote,
          feedback() {
            const notes = feedbackBySession.get(session.id) ?? [];
            consumed = notes.length;
            if (wakeSession) reactionNote = "<user_reaction>" + notes.join(" ") + "</user_reaction>";
            return notes;
          },
          signal: cancel,
          progress: preview?.update,
        });
        if (consumed) {
          const remaining = feedbackBySession.get(session.id)?.slice(consumed);
          if (remaining?.length) feedbackBySession.set(session.id, remaining);
          else feedbackBySession.delete(session.id);
        }
        sensitive = await protect(p, result.answer, slots.classifier || slots.small || slots.main, cancel);
      } finally {
        await preview?.finish(!!result);
      }
      cancel.throwIfAborted();
      if (!direct && sensitive) return await goPrivate();
      // Telegram cannot enable forwarding protection on an existing public message.
      if (record && sensitive && !record.versions[0]!.sensitive) {
        await restore?.(t("protectedRetry"));
        return;
      }
      if (cmd === "/compact") await session.reset();
      const active = cmd === "/compact" ? await openThread(p, link.id, topic) : session;

      const lastSeq = retry ? seq : (await active.append(reactionNote || text, result.answer)).lastSeq;
      if (m.guest_query_id || cmd === "/ask") return await say(result.answer);
      const voice = direct && !!(await media.voice(p));
      const served = models.find((entry) => entry.id === result.stats?.model);
      const label = String(served?.display_name || result.stats?.model || model);
      const provider = String(served?.provider_name || "");
      const variant = {
        answer: result.answer,
        operations: result.operations,
        sensitive,
        stats: result.stats && {
          ...result.stats,
          model: provider && !label.startsWith(provider + ":") ? provider + ": " + label : label,
        },
      };
      const ids: number[] = [];
      const body = await render(bot, p, {
        ...variant,
        target: direct ? target : { ...target, reply_parameters: { message_id: m.message_id } },
        locale,
        seq: lastSeq,
        sessionId: active.id,
        edit: record && messageId ? { messageId, index: record.versions.length, count: record.versions.length + 1 } : undefined,
        onDelivered: direct ? async (id) => {
          ids.push(id);
          await recordReply(app.id, m.chat.id, id, active.id);
        } : undefined,
        private: direct,
        voice,
      });
      if (direct) {
        const saved = record ?? await active.versions(lastSeq);
        const index = record ? saved.versions.length : 0;
        saved.versions[index] = { ...variant, answer: body };
        await saved.save(index, record && messageId ? [messageId] : ids);
        restore = undefined;
        if (record && record.ids.length > 1) {
          await bot.call("deleteMessages", { chat_id: m.chat.id, message_ids: record.ids.slice(0, -1) });
        }
      }
      if (destination && naming) {
        void topics.finish(bot, app.id, destination, p, slots.title || slots.small || model, [
          { role: "user", content: text }, { role: "assistant", content: result.answer },
        ], signal, session.rename);
      }
      if (!retry && voice && link.voice) await media.speak(p, bot, app.id, target, active.id + ":" + lastSeq, body, cancel, track(active.id));
    } catch (error) {
      if (signal.aborted) return;
      if (restore) {
        await restore(t(generating.get(key)?.controller.signal.aborted ? "stopped" : "failed"));
        return;
      }
      if (query) return await acknowledge(t("failed"));
      if (generating.get(key)?.controller.signal.aborted) return await say(t("stopped"));
      return await say(t(error instanceof ApiError && error.type === "permission" ? "denied" : "failed"));
    } finally {
      generating.delete(key);
      await acknowledge();
    }
  },
};

/** Dispatch Telegram updates without blocking the receiver while the agent streams. */
export async function receive(app: Connection, bot: Bot, update: Telegram.Update, signal: AbortSignal) {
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
  const service = update.message;
  const threadId = service?.message_thread_id ?? (service?.forum_topic_created && service.message_id);
  if (service?.chat.type === "private" && threadId) {
    const target = { chat_id: service.chat.id, message_thread_id: threadId };
    if (service.forum_topic_created?.is_name_implicit) await topics.enable(app.id, target);
    const name = service.forum_topic_edited?.name || service.forum_topic_created?.name;
    if (name && service.from && !service.from.is_bot) {
      if (service.forum_topic_edited?.name) await topics.disable(app.id, target);
      const auth = await identity.resolve(app, String(service.from.id));
      if (auth) {
        const thread = await openThread(auth.principal, auth.link.id, service.chat.id + ":" + threadId);
        if (service.forum_topic_created) await thread.resolveModel((await listModelsForUser(auth.principal.user)).slots.main);
        await thread.rename(name);
      }
    }
  }
  const cb = update.callback_query;
  if (cb && (!cb.message || !cb.data || cb.data === "noop")) return void await bot.call("answerCallbackQuery", { callback_query_id: cb.id });
  const reaction = update.message_reaction;
  const from = cb?.from ?? reaction?.user ?? update.guest_message?.from ?? update.message?.from;
  let wakeSession: string | undefined;
  let m = cb?.message ? { ...cb.message, text: "", caption: "", from } : (update.guest_message ?? update.message);
  if (reaction) {
    if (!from || from.is_bot || reaction.chat.type !== "private") return;
    const feedback = describeReaction(reaction.new_reaction[0]?.emoji ?? "");
    if (!feedback) return;
    const reply = await resolveReply(app.id, String(from.id), reaction.chat.id, reaction.message_id);
    if (!reply) return;
    const key = [app.id, "reaction", reply.sessionId, reaction.message_id].join(":");
    const receipt = await getDb().insert(schema.chatReceipt).values({ appId: app.id, key }).onConflictDoNothing().returning();
    if (!receipt.length) return;
    if (feedbackBySession.size >= 1024) feedbackBySession.delete(feedbackBySession.keys().next().value!);
    feedbackBySession.set(reply.sessionId, [...(feedbackBySession.get(reply.sessionId) ?? []).slice(-9), feedback]);
    const address = [app.id, reaction.chat.id, reply.threadId ?? 0, from.id].join(":");
    if (queues.has(address)) return;
    wakeSession = reply.sessionId;
    m = {
      chat: reaction.chat, message_id: reaction.message_id, message_thread_id: reply.threadId, from,
      text: "<system-reminder>Respond briefly to the reaction in the conversation language.</system-reminder>",
    };
  }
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
        if (!signal.aborted) await methods.message(app, bot, batch.find((item) => item.caption) ?? batch[0]!, sender, key, signal, cb, batch, wakeSession);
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
