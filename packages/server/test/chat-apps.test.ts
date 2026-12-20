import { create } from "@bufbuild/protobuf";
import { afterEach, expect, test, vi } from "vitest";
import { ApiError } from "../src/lib/errors.ts";
import { connections } from "../src/apps/connections.ts";
import { identity } from "../src/apps/identity.ts";
import { actions, fitsWidget, render, rich, splitAnswer, trySendWidget } from "../src/apps/render.ts";
import { getBranding } from "../src/services/branding.ts";
import { ServerBrandingSchema } from "../src/gen/harness/auth/v1/directory_pb.ts";
import { createSignInCard } from "../src/apps/signin.ts";
import { forkTitle, provisionalTitle, topics } from "../src/apps/topic.ts";
import { Bot } from "../src/apps/telegram.ts";
import { receive } from "../src/apps/updates.ts";
import { openThread, resolveReply } from "../src/apps/session.ts";
import { config, resetConfig } from "../src/env.ts";
import { getDb, schema } from "../src/db/index.ts";
import { ConnectTelegramRequestSchema } from "../src/gen/harness/apps/v1/apps_pb.ts";
import { authenticateAccessToken } from "../src/services/devices.ts";
import { anthropicThinkingText } from "./fixtures/upstream.ts";
import { MockUpstream, sse } from "./helpers/mock-upstream.ts";
import { adminApi, deviceLogin, startTestServer } from "./helpers/server.ts";

test("provisional Telegram titles use the first line and preserve Unicode at the desktop limit", () => {
  expect(provisionalTitle("  Как дела?  \nЕщё вопрос")).toBe("Как дела?");
  expect(forkTitle("Проект")).toBe("Проект (fork)");
  expect(forkTitle("🔥".repeat(150))).toBe("🔥".repeat(121) + " (fork)");
  expect(provisionalTitle("🔥".repeat(81))).toBe("🔥".repeat(80) + "…");
});

test.each(["en", "ru", "zh"])("sign-in widget fits Telegram limits in %s", async (locale) => {
  expect(fitsWidget((await createSignInCard(create(ServerBrandingSchema), locale)).html)).toBe(true);
});

afterEach(async () => {
  await connections.stop();
  resetConfig();
  vi.restoreAllMocks();
});

test("rich responses split on sentences, preserve Unicode and protect private copy actions", () => {
  expect(splitAnswer("First part. Second part.", 14)).toEqual(["First part.", "Second part."]);
  expect(splitAnswer("🍎".repeat(2000)).join("")).toBe("🍎".repeat(2000));
  const response = rich("A", [{ name: "ReadTasks", description: "Мои задачи <test>", status: "✓" }]);
  expect(response.markdown).toContain("<summary>Мои задачи &lt;test&gt;</summary>");
  expect(response.markdown).toContain("✓ ReadTasks");
  expect(fitsWidget("<b>OK</b>")).toBe(true);
  expect(fitsWidget("甲".repeat(12000))).toBe(false);
  expect(JSON.stringify(actions("secret", 2, false, true, "thread"))).not.toMatch(/secret|copy|voice/);
  const row = actions('a"><tg-button>\nb', 2, true, false, "thread");
  expect(row).toContain("voice:2:thread");
  expect(row).toContain("a&quot;&gt;&lt;tg-button&gt;&#10;b");
  expect(row.match(/<tg-button /g)).toHaveLength(4);
  expect(row).toMatch(/📋.*🔄.*🔊.*🔀/s);
});

test("choices attach to the final answer and never send the placeholder as a message", async () => {
  const ts = await startTestServer();
  try {
    const { accessToken } = await deviceLogin(ts);
    const p = (await authenticateAccessToken(accessToken))!;
    const bot = new Bot("123:" + "x".repeat(36), true);
    const call = vi.spyOn(bot, "call").mockResolvedValue(true);
    const options = {
      target: { chat_id: 7 }, locale: "ru", answer: "Что открыть?\n```choices\nЗадачи\nДокументы\n```",
      operations: [], seq: 1, sessionId: "thread", voice: false, sensitive: true, private: true,
    };
    const reply_markup = {
      keyboard: [[{ text: "Задачи" }], [{ text: "Документы" }]],
      input_field_placeholder: "Свой вариант", one_time_keyboard: true, resize_keyboard: true,
    };
    await render(bot, p, options);
    expect(call).toHaveBeenCalledExactlyOnceWith("sendRichMessage", expect.objectContaining({ reply_markup }));
    call.mockClear().mockResolvedValueOnce(true).mockRejectedValueOnce(new ApiError("upstream", "Rejected", { upstreamStatus: 400 }));
    await render(bot, p, { ...options, answer: "A".repeat(3600) + "\n\n" + options.answer });
    expect(call.mock.calls.map(([method]) => method)).toEqual(["sendRichMessage", "sendRichMessage", "sendMessage"]);
    expect(call.mock.calls[0]?.[1]).not.toHaveProperty("reply_markup");
    expect(call.mock.calls[2]?.[1]).toMatchObject({ text: "Что открыть?", reply_markup });
  } finally {
    await ts.close();
  }
});

test("HTML uses a private artifact by default and on explicit widget rejection", async () => {
  const ts = await startTestServer();
  try {
    const login = await deviceLogin(ts);
    const p = (await authenticateAccessToken(login.accessToken))!;
    const bot = new Bot("123:" + "x".repeat(36), true);
    const call = vi.spyOn(bot, "call").mockResolvedValue(true);
    const target = { chat_id: 7, message_thread_id: 33 };
    const options = {
      target, locale: "en", answer: "Chart\n```html\n<b>chart</b>\n```", operations: [],
      seq: 1, sessionId: "thread", voice: false, sensitive: true, private: true,
    };
    config().telegramWidgets = false;
    await render(bot, p, options);
    expect(call).toHaveBeenCalledExactlyOnceWith("sendRichMessage", expect.objectContaining({
      ...target, protect_content: true, rich_message: expect.objectContaining({ markdown: expect.stringContaining("/artifact/") }),
    }));
    config().telegramWidgets = true;
    call.mockClear().mockRejectedValueOnce(new ApiError("upstream", "Widget unavailable", { upstreamStatus: 400 }));
    await render(bot, p, options);
    expect(call.mock.calls.map(([method]) => method)).toEqual(["sendWidget", "sendRichMessage"]);
    const rows = await getDb().query.artifact.findMany();
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row).toMatchObject({ ownerId: p.user.id, visibility: "private", indexable: false });
    call.mockClear();
    expect(await render(bot, p, options)).toBe("Chart");
    expect(call).toHaveBeenCalledWith("sendWidget", { ...target, html: "<b>chart</b>", protect_content: true });
    expect(await getDb().query.artifact.findMany()).toHaveLength(2);
    call.mockRejectedValueOnce(new ApiError("upstream", "Unknown method", { upstreamStatus: 404 }));
    expect(await trySendWidget(bot, "<b>chart</b>", target)).toBe(false);
    call.mockClear().mockRejectedValueOnce(new ApiError("upstream", "Timeout"));
    await expect(render(bot, p, options)).rejects.toThrow("Timeout");
    expect(call).toHaveBeenCalledTimes(1);
  } finally {
    await ts.close();
  }
});

test("group mentions and guest requests use their own reply paths without inline mode", async () => {
  const server = await startTestServer();
  try {
    const [app] = await getDb().insert(schema.chatApp)
      .values({ id: "123", username: "HarnessBot", token: "test", cloud: true, userIds: [] })
      .returning();
    const bot = new Bot("123:" + "a".repeat(36), true);
    const call = vi.spyOn(bot, "call").mockResolvedValue(true);
    const signal = AbortSignal.timeout(5000);
    const message = { message_id: 42, chat: { type: "group", id: -7 }, from: { id: 8 }, text: "@HarnessBot hello" };
    await receive(app!, bot, { update_id: 1, message }, signal);
    await vi.waitFor(() => expect(call).toHaveBeenCalledWith(
      "sendMessage",
      expect.objectContaining({ chat_id: -7, reply_parameters: { message_id: 42 } }),
    ));
    await receive(app!, bot, { update_id: 2, guest_message: { ...message, guest_query_id: "guest" } }, signal);
    await vi.waitFor(() => expect(call).toHaveBeenCalledWith(
      "answerGuestQuery",
      expect.objectContaining({ guest_query_id: "guest" }),
    ));
    expect(call).toHaveBeenCalledTimes(2);
  } finally {
    await server.close();
  }
});

test("webhook takeover needs confirmation, binding needs the original sender and tokens stay private", async () => {
  const ts = await startTestServer();
  try {
    const login = await deviceLogin(ts);
    const p = (await authenticateAccessToken(login.accessToken))!;
    const calls: string[] = [];
    const token = "123:" + "x".repeat(36);
    const stub = vi.spyOn(Bot.prototype, "call").mockImplementation(async (method) => {
      calls.push(method);
      if (method === "getWebhookInfo") return { url: "https://example.org/existing" };
      if (method === "getMe") return { id: 123, username: "HarnessBot", is_bot: true };
      if (method === "getUpdates") return await new Promise(() => {});
      return true;
    });
    const req = create(ConnectTelegramRequestSchema, { token, cloud: true });
    expect(await connections.connect(req)).toEqual({ webhookConflict: true });
    expect(calls).toEqual(["getWebhookInfo"]);
    req.replaceWebhook = true;
    expect(JSON.stringify(await connections.connect(req))).not.toContain(token);
    expect(stub).toHaveBeenCalledWith(
      "setMySettings",
      expect.objectContaining({ has_topics_enabled: true, can_manage_bots: true, supports_inline_queries: false, supports_guest_queries: true, can_communicate_with_bots: true }),
    );
    const app = (await getDb().query.chatApp.findFirst())!;
    expect(app.token).not.toContain(token);
    const init = { message_id: 1, chat: { type: "private", id: 7 }, text: "hello" };
    const origin = config().publicUrl;
    const loopback = new URL(origin);
    loopback.hostname = "localhost";
    config().publicUrl = loopback.origin;
    const message = { ...init, message_thread_id: 33, from: { id: 7, language_code: "ru" }, text: "/start" };
    const bot = new Bot(token, true);
    config().telegramWidgets = true;
    await receive(app, bot, { update_id: 101, message }, AbortSignal.timeout(5000));
    await vi.waitFor(() => expect(calls).toContain("sendWidget"));
    const card = stub.mock.calls.find(([method]) => method === "sendWidget")![1];
    expect(card).toMatchObject({
      chat_id: 7,
      message_thread_id: 33,
      html: (await createSignInCard(await getBranding(), "ru")).html,
      reply_markup: { inline_keyboard: [[{ text: "Войти в Harness", url: expect.any(String) }]] },
    });
    if (!card || card instanceof FormData) throw new Error("Expected widget fields");
    expect(card.html).not.toContain("/device");
    const button = new URL((card.reply_markup as { inline_keyboard: { url: string }[][] }).inline_keyboard[0]![0]!.url);
    expect(button.hostname).toBe("127.0.0.1");
    const redirect = await fetch(button, { redirect: "manual" });
    expect(redirect.status).toBe(303);
    const destination = new URL(redirect.headers.get("location")!);
    expect(destination.origin).toBe(loopback.origin);
    expect(destination.pathname).toBe("/device");
    const path = destination.searchParams.get("return")!;
    expect(path).toBe(button.searchParams.get("return"));
    config().publicUrl = origin;
    const response = await fetch(ts.url + path, { headers: { cookie: login.cookie } });
    const page = await response.text();
    expect(page).toContain("tg://resolve?");
    expect(page).toContain('href="https://t.me/HarnessBot?start=');
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    const expired = await fetch(ts.url + path, { headers: { cookie: login.cookie } });
    expect(expired.status).toBe(403);
    expect(await expired.text()).not.toContain("tg://");
    const key = page.match(/start=([a-f0-9]+)/)?.[1]!;
    expect(key).toBeTruthy();
    expect(await identity.finish(app, "8", key)).toBeUndefined();
    expect(await identity.finish(app, "7", key)).toEqual(message);
    expect(await identity.finish(app, "7", key)).toBeUndefined();
    expect((await identity.resolve(app, "7"))?.principal.user.id).toBe(p.user.id);
    await expect(identity.resolve({ ...app, userIds: ["other"] }, "7")).rejects.toMatchObject({ type: "permission" });
    const webhook = ts.url + "/api/apps/telegram/123";
    expect((await fetch(webhook, { method: "POST", body: "{}" })).status).toBe(403);
    const update = { update_id: 12345, message: { ...init, from: { id: 7 }, text: "/start" } };
    for (let i = 0; i < 2; i++) {
      expect(
        (
          await fetch(webhook, {
            method: "POST",
            headers: { "x-telegram-bot-api-secret-token": new Bot(token, true).secret() },
            body: JSON.stringify(update),
          })
        ).status,
      ).toBe(200);
    }
    await vi.waitFor(() => expect(calls.filter((c) => c === "sendMessage")).toHaveLength(1));
    const original = (await identity.resolve(app, "7"))!.link;
    await identity.logout(app, "7");
    expect(await identity.resolve(app, "7")).toBeUndefined();
    config().telegramWidgets = false;
    await receive(app, bot, { update_id: 102, message }, AbortSignal.timeout(5000));
    await vi.waitFor(() => expect(stub).toHaveBeenCalledWith("sendPhoto", expect.any(FormData)));
    expect(calls.filter((method) => method === "sendWidget")).toHaveLength(1);
    const photo = stub.mock.calls.find(([method]) => method === "sendPhoto")![1];
    if (!(photo instanceof FormData)) throw new Error("Expected multipart photo");
    expect(photo.get("message_thread_id")).toBe("33");
    expect(photo.get("caption")).toContain("Подключите аккаунт");
    expect(photo.get("protect_content")).toBe("true");
    expect(photo.get("photo")).toMatchObject({ type: "image/png" });
    expect(JSON.parse(String(photo.get("reply_markup")))).toEqual({
      inline_keyboard: [[{ text: "Войти в Harness", url: expect.stringContaining("/device") }]],
    });
    await identity.bind(app.id, "7", p.user.id);
    expect((await identity.resolve(app, "7"))!.link.id).toBe(original.id);
    await identity.forget(app, "7");
    expect(await getDb().query.chatLink.findFirst()).toBeUndefined();
    await identity.bind(app.id, "7", p.user.id);
    await connections.disconnect(app.id);
    expect(await identity.resolve(app, "7")).toBeUndefined();
  } finally {
    await ts.close();
  }
});

test.runIf(process.env.HARNESS_CHAT_AGENT)("Go agent turns stream through the existing authenticated gateway", async () => {
  const ts = await startTestServer();
  const upstream = await new MockUpstream().start();
  try {
    const { accessToken } = await deviceLogin(ts);
    const p = (await authenticateAccessToken(accessToken))!;
    expect(
      (
        await adminApi(ts.url, accessToken, "POST", "/api/admin/providers", {
          id: "ai",
          type: "anthropic",
          base_url: upstream.url,
          api_key: "test-key-for-chat",
          allow_private_network: true,
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await adminApi(ts.url, accessToken, "POST", "/api/admin/models", {
          id: "chat",
          provider_id: "ai",
          upstream_model: "claude-up",
          pricing: { input: 1, output: 5 },
          context_window: 200000,
          max_output_tokens: 8192,
        })
      ).status,
    ).toBe(201);
    expect((await adminApi(ts.url, accessToken, "PUT", "/api/admin/slots", { main: "chat", classifier: "chat" })).status).toBe(200);
    const bot = new Bot("123:" + "a".repeat(36), true);
    const calls = vi.spyOn(bot, "call").mockImplementation(async (method) =>
      method === "sendRichMessage" ? { message_id: 81 } : true,
    );
    const [app] = await getDb()
      .insert(schema.chatApp)
      .values({ id: "123", username: "HarnessBot", token: "test", cloud: true, userIds: [] })
      .returning();
    await identity.bind(app!.id, "7", p.user.id);
    upstream.enqueue({ sse: sse([
      ["message_start", { type: "message_start", message: { id: "first", role: "assistant", type: "message", content: [], usage: { input_tokens: 10, output_tokens: 1 } } }],
      ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "tool1", name: "ReadTasks", input: {} } }],
      ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify({ query: "", description: "Мои задачи" }) } }],
      ["content_block_stop", { type: "content_block_stop", index: 0 }],
      ["message_delta", { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 20 } }],
      ["message_stop", { type: "message_stop" }],
    ]) });
    upstream.enqueue({ sse: anthropicThinkingText });
    upstream.enqueue({ sse: anthropicThinkingText });
    await receive(
      app!,
      bot,
      {
        update_id: 1,
        message: { message_id: 1, chat: { type: "private", id: 7 }, from: { id: 7 }, message_thread_id: 33, text: "Покажи мои задачи" },
      },
      AbortSignal.timeout(15000),
    );
    await vi.waitFor(
      () =>
        expect(calls).toHaveBeenCalledWith(
          "sendRichMessage",
          expect.objectContaining({
            chat_id: 7,
            message_thread_id: 33,
            protect_content: true,
            rich_message: expect.objectContaining({ markdown: expect.stringMatching(/^<details><summary>Мои задачи<\/summary>[\s\S]*✓ ReadTasks[\s\S]*Hello[\s\S]*<tg-button-row[\s\S]*<\/tg-button-row>$/) }),
          }),
        ),
      { timeout: 15000 },
    );
    const drafts = calls.mock.calls.filter(([method]) => method === "sendRichMessageDraft");
    expect(drafts.at(-2)?.[1]).toMatchObject({ rich_message: { markdown: expect.stringMatching(/Hel$/) } });
    expect(drafts.at(-1)?.[1]).toMatchObject({ rich_message: { markdown: expect.stringMatching(/Hello$/) } });
    expect(calls.mock.calls.at(-1)?.[0]).toBe("sendRichMessage");
    const delivered = calls.mock.calls.find(([method]) => method === "sendRichMessage")?.[1];
    expect(delivered).not.toHaveProperty("reply_markup");
    expect(delivered).toMatchObject({
      rich_message: { markdown: expect.stringMatching(/Hello\n\n<code>[^<]*chat · 1\.2k in · 62 out · &lt;\$0\.01 · [^<]+<\/code>\n\n<tg-button-row/) },
    });
    expect(JSON.stringify(calls.mock.calls)).not.toContain("Let me think");
    const auth = await identity.resolve(app!, "7");
    const thread = await openThread(p, auth!.link.id, "7:33");
    expect(await thread.read()).toEqual([
      { role: "user", content: "Покажи мои задачи" },
      { role: "assistant", content: "Hello" },
    ]);
    expect(upstream.requests).toHaveLength(3);
    for (const { body } of upstream.requests.slice(0, 2)) {
      const system = JSON.stringify(body.system);
      expect(system).toContain("Use the language of the user's latest request");
      expect(system).toContain("even after tool errors");
      expect(system).not.toContain("Reply in en");
      const search = body.tools.find((tool: { name: string }) => tool.name === "WebSearch");
      expect(search.input_schema.properties.description.description).toContain("language of the user's latest request");
    }
    expect(upstream.requests[0]?.body.tools.map((tool: { name: string }) => tool.name)).toContain("KnowledgeSearch");
    await vi.waitFor(async () => expect(await resolveReply(app!.id, "7", 7, 81)).toEqual({ sessionId: thread.id, threadId: 33 }));
    expect(await resolveReply(app!.id, "7", 7, 82)).toBeUndefined();
    expect(await resolveReply(app!.id, "8", 7, 81)).toBeUndefined();
    upstream.enqueue({ sse: anthropicThinkingText });
    upstream.enqueue({ sse: anthropicThinkingText });
    calls.mockClear();
    await receive(app!, bot, {
      update_id: 2,
      message_reaction: { chat: { id: 7, type: "private" }, message_id: 81, user: { id: 7 }, new_reaction: [{ emoji: "👍" }] },
    }, AbortSignal.timeout(15000));
    await vi.waitFor(() => expect(calls).toHaveBeenCalledWith("sendRichMessage", expect.objectContaining({
      chat_id: 7, message_thread_id: 33,
    })), { timeout: 15000 });
    expect(JSON.stringify(upstream.requests[3]?.body.system)).toContain("User reacted with 👍 (thumbs up)");
    expect(JSON.stringify(upstream.requests[3]?.body.messages)).not.toContain("thumbs up");
    calls.mockClear();
    await receive(app!, bot, {
      update_id: 3,
      callback_query: { id: "pick", from: { id: 7 }, data: "model:0",
        message: { message_id: 84, chat: { type: "private", id: 7 }, message_thread_id: 33 } },
    }, AbortSignal.timeout(15000));
    await vi.waitFor(() => expect(calls).toHaveBeenCalledWith("editMessageText", expect.objectContaining({
      chat_id: 7, message_id: 84, reply_markup: { inline_keyboard: [[expect.objectContaining({ text: expect.stringMatching(/^✓ /) })]] },
    })));
    expect(calls.mock.calls.some(([method]) => method.startsWith("send"))).toBe(false);
    calls.mockClear();
    upstream.enqueue({ sse: anthropicThinkingText.replaceAll("Hello", "Goodbye") });
    upstream.enqueue({ sse: anthropicThinkingText });
    const callback = async (data: string, id: number) => receive(app!, bot, {
      update_id: id, callback_query: { id: String(id), from: { id: 7 }, data,
        message: { message_id: 81, chat: { type: "private", id: 7 }, message_thread_id: 33 } },
    }, AbortSignal.timeout(15000));
    await callback("retry:2:" + thread.id, 20);
    await vi.waitFor(() => expect(calls).toHaveBeenCalledWith("editMessageText", expect.objectContaining({
      chat_id: 7, message_id: 81, rich_message: expect.objectContaining({ markdown: expect.stringContaining('data="noop">2/2</tg-button>') }),
    })), { timeout: 15000 });
    expect(calls.mock.calls.some(([method]) => method.startsWith("send"))).toBe(false);
    expect(calls).toHaveBeenCalledWith("editMessageText", expect.objectContaining({ message_id: 81, text: expect.any(String) }));
    await vi.waitFor(async () => expect((await thread.versions(2)).selected).toBe(1));
    const requests = upstream.requests.length;
    for (const [index, data] of ["noop", "v:2:" + thread.id + ":1:0"].entries()) {
      calls.mockClear();
      await callback(data, 30 + index);
      await vi.waitFor(() => expect(calls).toHaveBeenCalledWith("answerCallbackQuery", { callback_query_id: String(30 + index) }));
      expect(calls).toHaveBeenCalledTimes(1);
    }
    await callback("v:2:" + thread.id + ":0:0", 21);
    await vi.waitFor(async () => expect((await thread.versions(2)).selected).toBe(0));
    expect((await thread.read(2)).at(-1)?.content).toBe("Hello");
    expect(upstream.requests).toHaveLength(requests);
    calls.mockClear();
    const target = { chat_id: 7, message_thread_id: 44 };
    const service = { message_id: 44, message_thread_id: 44, chat: { id: 7, type: "private" }, from: { id: 7 } };
    const signal = AbortSignal.timeout(15000);
    calls.mockClear();
    await receive(app!, bot, { update_id: 4, message: { ...service, forum_topic_created: { name: "Custom" } } }, signal);
    expect(await topics.start(bot, app!.id, target, "Question", signal)).toBe(false);
    expect(calls).not.toHaveBeenCalled();
    await receive(app!, bot, { update_id: 5, message: { ...service, forum_topic_created: { name: "New Chat", is_name_implicit: true } } }, signal);
    expect(await topics.start(bot, app!.id, target, "First line\nNext", signal)).toBe(true);
    expect(calls).toHaveBeenCalledWith("editForumTopic", { ...target, name: "First line" }, expect.anything());
    upstream.enqueue({ sse: anthropicThinkingText });
    const history = await thread.read();
    await topics.finish(bot, app!.id, target, p, "chat", history, signal);
    expect(calls).toHaveBeenCalledWith("editForumTopic", { ...target, name: "Hello" }, expect.anything());
    expect(JSON.stringify(upstream.requests.at(-1)?.body.messages)).toContain("Покажи мои задачи");
    await topics.enable(app!.id, target);
    const before = calls.mock.calls.length;
    upstream.enqueue({ sse: anthropicThinkingText });
    const finishing = topics.finish(bot, app!.id, target, p, "chat", history, signal);
    await receive(app!, bot, { update_id: 6, message: { ...service, forum_topic_edited: { name: "Manual" } } }, signal);
    await finishing;
    expect((await openThread(p, auth!.link.id, "7:44")).title).toBe("Manual");
    expect(calls).toHaveBeenCalledTimes(before);
    await thread.reset();
    expect(await resolveReply(app!.id, "7", 7, 81)).toBeUndefined();
  } finally {
    await ts.close();
    await upstream.stop();
  }
});

test("an unsupported Telegram flag does not block the remaining settings or delivery", async () => {
  const server = await startTestServer();
  try {
    const flags: string[] = [];
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const call = vi.spyOn(Bot.prototype, "call").mockImplementation(async (method, fields) => {
      if (method === "getWebhookInfo") return { url: "" };
      if (method === "getMe") return { id: 123, username: "HarnessBot", is_bot: true };
      if (method === "getUpdates") return new Promise(() => {});
      if (method === "setMySettings") {
        const keys = Object.keys(fields ?? {});
        if (keys.length === 1) flags.push(keys[0]!);
        if (keys.includes("can_manage_bots")) throw new ApiError("upstream", "Telegram rejected setMySettings", { upstreamStatus: 400 });
      }
      return true;
    });
    const result = await connections.connect(create(ConnectTelegramRequestSchema, { token: "123:" + "a".repeat(36), cloud: true }));
    expect(result).toMatchObject({ apps: [{ id: "123" }] });
    expect(flags).toContain("has_topics_enabled");
    expect(flags).toContain("callback_query_mode");
    expect(warning).toHaveBeenCalledWith("[chat apps] Telegram declined setting", "can_manage_bots");
    expect(call.mock.calls.some(([method]) => method === "setMyCommands")).toBe(true);
    await connections.disconnect("123");
  } finally {
    await connections.stop();
    await server.close();
  }
});
