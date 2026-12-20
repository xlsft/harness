import { setTimeout as delay } from "node:timers/promises";
import { and, eq, inArray, isNull, like, lt, or } from "drizzle-orm";
import { getDb, schema } from "../db/index.ts";
import { config } from "../env.ts";
import { ChatMode, type ConnectTelegramRequest } from "../gen/harness/apps/v1/apps_pb.ts";
import { Mutex } from "../lib/async.ts";
import { decryptSecret, encryptSecret } from "../lib/crypto.ts";
import { ApiError } from "../lib/errors.ts";
import { identity, type Connection } from "./identity.ts";
import { commands } from "./locale.ts";
import { local } from "./local.ts";
import { Bot, webhookUrl, type Telegram } from "./telegram.ts";
import { receive, runSchedules } from "./updates.ts";

const apps = schema.chatApp;
const workers = new Map<string, AbortController>();
const changes = new Mutex();
const TELEGRAM_WEBHOOK_CHECK_MS = 60_000;

type WebhookInfo = { url: string; pending_update_count: number; last_error_date?: number };

/** Only fall back for a missing endpoint or delivery errors from this registration with a backlog. */
export function resolveDelivery(info: WebhookInfo, url: string | undefined, registeredAt: number) {
  if (!info.url) return "poll";
  if (info.url !== url) return "foreign";
  if (info.pending_update_count && info.last_error_date && info.last_error_date >= registeredAt) return "poll";
  return "webhook";
}

const updates = [
  "message",
  "managed_bot",
  "guest_message",
  "message_reaction",
  "callback_query",
  "stopped_message_generation",
  "widget_query",
];
let timer: ReturnType<typeof setInterval> | undefined;
const methods = {
  client(app: Connection) {
    return new Bot(decryptSecret(app.token, "telegram:" + app.id), app.cloud);
  },
  async applySettings(bot: Bot, settings: Record<string, boolean | string>) {
    try {
      await bot.call("setMySettings", settings);
    } catch (error) {
      if (!(error instanceof ApiError) || error.upstreamStatus !== 400) throw error;
      // Telegram rejects the whole batch when one optional setting is unavailable.
      // Enable group and topic support before applying their dependent flags.
      for (const [name, value] of Object.entries(settings)) {
        try {
          await bot.call("setMySettings", { [name]: value });
        } catch (cause) {
          if (!(cause instanceof ApiError) || cause.upstreamStatus !== 400) throw cause;
          console.warn("[chat apps] Telegram declined setting", name);
        }
      }
    }
  },
  async configure(bot: Bot, child: boolean) {
    const settings = {
      can_join_groups: true,
      supports_inline_queries: false,
      supports_guest_queries: true,
      has_topics_enabled: true,
      allows_users_to_create_topics: true,
      has_topic_sidebar: true,
      can_communicate_with_bots: true,
      ...(!child && { can_manage_bots: true }),
      callback_query_mode: "default",
    };
    await methods.applySettings(bot, settings);
    for (const language_code of ["", "ru", "zh"]) {
      await bot.call("setMyCommands", { language_code, commands: commands(language_code, child) });
    }
    if (config().publicUrl.startsWith("https://")) {
      await bot.call("setChatMenuButton", {
        menu_button: { type: "web_app", text: "Harness", web_app: { url: config().publicUrl + "/?miniapp=telegram" } },
      });
    }
  },
  async register(app: Connection, bot: Bot, signal: AbortSignal) {
    const url = webhookUrl(app.cloud, app.id);
    if (url) {
      try {
        await bot.call("setWebhook", { url, secret_token: bot.secret(), allowed_updates: updates }, signal);
        return true;
      } catch {
        signal.throwIfAborted();
      }
    }
    await bot.call("deleteWebhook", {}, signal);
    return false;
  },
  async monitor(app: Connection, bot: Bot, signal: AbortSignal) {
    const url = webhookUrl(app.cloud, app.id);
    const registeredAt = Math.floor(Date.now() / 1000);
    while (!signal.aborted) {
      await delay(TELEGRAM_WEBHOOK_CHECK_MS, undefined, { signal });
      try {
        const info = await bot.call<WebhookInfo>("getWebhookInfo", {}, signal);
        signal.throwIfAborted();
        const delivery = resolveDelivery(info, url, registeredAt);
        if (delivery === "foreign") {
          methods.cancel(app.id);
          return;
        }
        if (delivery === "webhook") continue;
        if (info.url) await bot.call("deleteWebhook", {}, signal);
      } catch {
        // A failed health check alone does not establish that Telegram cannot deliver.
        continue;
      }
      return methods.poll(app, bot, signal);
    }
  },
  async poll(app: Connection, bot: Bot, signal: AbortSignal) {
    let offset = app.offset;
    let pause = 1000;
    while (!signal.aborted) {
      try {
        const batch = await bot.call<Telegram.Update[]>("getUpdates", { offset, timeout: 25, allowed_updates: updates }, signal);
        for (const item of batch) {
          signal.throwIfAborted();
          await methods.process(app, bot, item, signal);
          offset = item.update_id + 1;
          await getDb().update(apps).set({ offset }).where(eq(apps.id, app.id));
        }
        pause = 1000;
      } catch (error) {
        if (signal.aborted) return;
        pause = Math.max(Math.min(pause * 2, 60000), error instanceof ApiError ? (error.retryAfterMs ?? 0) : 0);
        await delay(pause, undefined, { signal });
      }
    }
  },
  async start(app: Connection, bot: Bot) {
    workers.get(app.id)?.abort();
    const controller = new AbortController();
    workers.set(app.id, controller);
    const signal = controller.signal;
    let registered;
    try {
      registered = await methods.register(app, bot, signal);
    } catch (error) {
      methods.cancel(app.id);
      throw error;
    }
    const delivery = registered ? methods.monitor : methods.poll;
    void delivery(app, bot, signal).catch(() => {
      if (!signal.aborted) workers.delete(app.id);
    });
  },
  cancel(id: string) {
    workers.get(id)?.abort();
    workers.delete(id);
  },
  async prepare(app: Connection) {
    if (app.cloud) return;
    if (!app.localCredentials) throw new ApiError("invalid_request", "Missing local credentials");
    await local.ensure(app.id, app.localCredentials, () => methods.cancel(app.id));
  },
  async validate(req: ConnectTelegramRequest) {
    if (req.groupIds.some((group) => !/^-\d+$/.test(group))) throw new ApiError("invalid_request", "Invalid Telegram group");
    if (req.userIds.length) {
      const users = await getDb().select({ id: schema.user.id }).from(schema.user).where(inArray(schema.user.id, req.userIds));
      if (users.length !== req.userIds.length) throw new ApiError("invalid_request", "Invalid audience");
    }
    if (req.directoryGroupIds.length) {
      const groups = schema.directoryGroup;
      const rows = await getDb().select({ id: groups.id }).from(groups).where(inArray(groups.id, req.directoryGroupIds));
      if (rows.length !== req.directoryGroupIds.length) throw new ApiError("invalid_request", "Invalid directory group");
    }
  },
  async activate(app: Connection, previous?: Connection) {
    methods.cancel(app.id);
    const bot = methods.client(app);
    if (!app.cloud) {
      await methods.prepare(app);
      if (!previous?.localCredentials || previous.cloud) await new Bot(decryptSecret(app.token, "telegram:" + app.id), true).call("logOut");
    } else if (previous?.localCredentials && !previous.cloud) {
      await methods.prepare(previous);
      await methods.client(previous).call("logOut");
      await local.stop(app.id);
    }
    const me = await bot.call<Telegram.User>("getMe");
    if (!me.is_bot || String(me.id) !== app.id || !me.username || !/^\w+$/.test(me.username))
      throw new ApiError("invalid_request", "Bot identity mismatch");
    app.username = me.username;
    await methods.configure(bot, !!app.parentId);
    return bot;
  },
  async install(next: Connection[], previous: Connection[]) {
    const ready = new Map<string, Bot>();
    const touched: Connection[] = [];
    let persisted = false;
    try {
      for (const app of next) {
        touched.push(app);
        const old = previous.find((row) => row.id === app.id);
        if (old && old.cloud === app.cloud && old.token === app.token && old.localCredentials === app.localCredentials && workers.has(app.id)) {
          ready.set(app.id, methods.client(app));
        } else ready.set(app.id, await methods.activate(app, old));
      }
      await getDb().transaction(async (tx) => {
        for (const app of next) {
          const { id, offset, ...values } = app;
          await tx.insert(apps).values(app).onConflictDoUpdate({ target: apps.id, set: values });
        }
      });
      persisted = true;
      for (const app of next) await methods.start(app, ready.get(app.id)!);
    } catch (error) {
      for (const app of touched) {
        methods.cancel(app.id);
        await local.stop(app.id);
      }
      if (persisted)
        await getDb().transaction(async (tx) => {
          for (const app of next) {
            const old = previous.find((row) => row.id === app.id);
            if (old) await tx.update(apps).set(old).where(eq(apps.id, app.id));
            else await tx.delete(apps).where(eq(apps.id, app.id));
          }
        });
      for (const old of previous) {
        try {
          await methods.restore(old);
        } catch {
          console.warn("[chat apps] restore deferred");
        }
      }
      throw error;
    }
  },
  async change(req: ConnectTelegramRequest, original?: Connection) {
    await methods.validate(req);
    const token = req.token.trim() || (original && decryptSecret(original.token, "telegram:" + original.id));
    if (!token) throw new ApiError("invalid_request", "Missing bot token");
    const remote = new Bot(token, true);
    const id = token.split(":")[0]!;
    if (original && original.id !== id) throw new ApiError("invalid_request", "Token belongs to another bot");
    const previous = await getDb()
      .select()
      .from(apps)
      .where(or(eq(apps.id, id), eq(apps.parentId, id)));
    if (previous.length && !original) throw new ApiError("conflict", "Already connected");
    const localCredentials = local.credentials(id, req, original?.localCredentials);
    const current = original?.localCredentials && !original.cloud ? new Bot(token, false) : remote;
    if (original && !original.cloud && original.localCredentials) await methods.prepare(original);
    const info = await current.call<{ url: string }>("getWebhookInfo");
    if (info.url && (!original || info.url !== webhookUrl(original.cloud, id)) && !req.replaceWebhook) return { webhookConflict: true };
    const root: Connection = {
      id,
      username: original?.username ?? "",
      parentId: null,
      owner: null,
      token: original && !req.token.trim() ? original.token : encryptSecret(token, "telegram:" + id),
      cloud: req.cloud,
      localCredentials,
      userIds: req.userIds,
      directoryGroupIds: req.directoryGroupIds,
      groupIds: req.groupIds,
      offset: original?.offset ?? 0,
    };
    const children = previous
      .filter((row) => row.parentId === id)
      .map((row) => ({
        ...row,
        cloud: req.cloud,
        groupIds: req.groupIds,
        localCredentials: original?.localCredentials === localCredentials ? row.localCredentials : local.inherit(id, row.id, localCredentials),
      }));
    await methods.install([root, ...children], previous);
    return connections.list();
  },
  async managed(app: Connection, bot: Bot, item: NonNullable<Telegram.Update["managed_bot"]>) {
    if (app.parentId) return;
    const sender = String(item.user.id);
    const auth = await identity.resolve(app, sender);
    const user_id = item.bot.id;
    if (!auth) {
      const removed = await getDb()
        .delete(apps)
        .where(and(eq(apps.id, String(user_id)), eq(apps.parentId, app.id)))
        .returning();
      if (!removed.length) return;
      methods.cancel(String(user_id));
      await local.remove(String(user_id));
      return;
    }
    await bot.call("setManagedBotAccessSettings", { user_id, is_access_restricted: true });
    const token = await bot.call<string>("getManagedBotToken", { user_id });
    const id = String(user_id);
    if (token.split(":")[0] !== id) throw new ApiError("invalid_request", "Managed bot mismatch");
    const previous = await getDb().query.chatApp.findFirst({ where: eq(apps.id, id) });
    if (previous && previous.parentId !== app.id) throw new ApiError("conflict", "Already connected");
    const child: Connection = {
      id,
      username: "",
      parentId: app.id,
      owner: sender,
      cloud: app.cloud,
      offset: previous?.offset ?? 0,
      userIds: [auth.link.userId],
      groupIds: app.groupIds,
      directoryGroupIds: [],
      token: encryptSecret(token, "telegram:" + id),
      localCredentials: local.inherit(app.id, id, app.localCredentials),
    };
    await methods.install([child], previous ? [previous] : []);
    if (previous && previous.owner !== sender) await getDb().delete(schema.chatLink).where(eq(schema.chatLink.appId, id));
    await identity.bind(child.id, sender, auth.link.userId);
    await bot.call("sendMessage", { chat_id: sender, text: "https://t.me/" + child.username, reply_markup: { remove_keyboard: true } });
  },
  async process(app: Connection, bot: Bot, item: Telegram.Update, signal: AbortSignal) {
    if (!Number.isSafeInteger(item.update_id)) throw new ApiError("invalid_request", "Invalid update");
    const key = app.id + ":update:" + item.update_id;
    const receipt = await getDb().insert(schema.chatReceipt).values({ appId: app.id, key }).onConflictDoNothing().returning();
    if (!receipt.length) return;
    try {
      if (item.managed_bot) await changes.run(() => methods.managed(app, bot, item.managed_bot!));
      else await receive(app, bot, item, signal);
    } catch (error) {
      await getDb().delete(schema.chatReceipt).where(eq(schema.chatReceipt.key, key));
      throw error;
    }
  },
  async restore(app: Connection) {
    await methods.prepare(app);
    const bot = methods.client(app);
    const info = await bot.call<WebhookInfo>("getWebhookInfo");
    if (info.url && info.url !== webhookUrl(app.cloud, app.id)) return;
    // Previously connected bots retain Telegram-side settings across restarts.
    const me = await bot.call<{ supports_inline_queries: boolean; supports_guest_queries: boolean }>("getMe");
    if (me.supports_inline_queries || me.supports_guest_queries === false) {
      await methods.applySettings(bot, { supports_inline_queries: false, supports_guest_queries: true });
    }
    await methods.start(app, bot);
  },
};

/** Manage bot credentials, worker lifecycle and verified webhook delivery. */
export const connections = {
  async list() {
    const rows = await getDb().select().from(apps).where(isNull(apps.parentId));
    return {
      localAvailable: local.available(),
      apps: rows.map(({ id, username, userIds, groupIds, directoryGroupIds, cloud }) => ({
        id,
        username,
        userIds,
        groupIds,
        directoryGroupIds,
        cloud,
        mode: ChatMode.READ_ONLY,
      })),
    };
  },
  async connect(req: ConnectTelegramRequest) {
    return changes.run(() => methods.change(req));
  },
  async update(id: string, req?: ConnectTelegramRequest) {
    return changes.run(async () => {
      const app = await getDb().query.chatApp.findFirst({ where: and(eq(apps.id, id), isNull(apps.parentId)) });
      if (!app || !req) throw new ApiError("invalid_request", "Invalid bot settings");
      return methods.change(req, app);
    });
  },
  async disconnect(id: string) {
    return changes.run(async () => {
      const rows = await getDb()
        .select()
        .from(apps)
        .where(or(eq(apps.id, id), eq(apps.parentId, id)));
      for (const app of rows) {
        methods.cancel(app.id);
        const bot = methods.client(app);
        try {
          const info = await bot.call<{ url: string }>("getWebhookInfo");
          if (!info.url || info.url === webhookUrl(app.cloud, app.id)) {
            if (info.url) await bot.call("deleteWebhook");
            if (!app.cloud) await bot.call("logOut");
          }
        } catch {
          // Revoked tokens must still be removable. Unknown webhooks fail closed.
        }
        await local.remove(app.id);
      }
      await getDb()
        .delete(apps)
        .where(or(eq(apps.id, id), eq(apps.parentId, id)));
      return connections.list();
    });
  },
  async webhook(id: string, secret: string | null, request: Request) {
    const app = await getDb().query.chatApp.findFirst({ where: eq(apps.id, id) });
    if (!app || !secret) return false;
    const worker = workers.get(id);
    if (!worker) throw new ApiError("upstream", "Bot restarting");
    const bot = methods.client(app);
    if (secret !== bot.secret()) return false;
    await methods.process(app, bot, (await request.json()) as Telegram.Update, worker.signal);
    return true;
  },
  async start() {
    if (timer) return;
    let busy = false;
    async function recover() {
      if (busy) return;
      busy = true;
      try {
        const receipts = schema.chatReceipt;
        await getDb()
          .delete(receipts)
          .where(and(like(receipts.key, "%:update:%"), lt(receipts.createdAt, new Date(Date.now() - 172800000))));
        for (const row of await getDb().select({ id: apps.id }).from(apps)) {
          if (!timer) break;
          try {
            await changes.run(async () => {
              if (!timer) return;
              const app = await getDb().query.chatApp.findFirst({ where: eq(apps.id, row.id) });
              if (!app) return;
              if (!workers.has(app.id)) await methods.restore(app);
              const worker = workers.get(app.id);
              if (worker) await runSchedules(app, methods.client(app), worker.signal);
            });
          } catch {
            console.warn("[chat apps] bot recovery will retry");
          }
        }
      } catch {
        console.warn("[chat apps] delivery recovery will retry");
      } finally {
        busy = false;
      }
    }
    timer = setInterval(recover, 60000);
    timer.unref();
    void recover();
  },
  async stop() {
    clearInterval(timer);
    timer = undefined;
    await changes.run(async () => {
      for (const id of workers.keys()) methods.cancel(id);
      await local.shutdown();
    });
  },
};
