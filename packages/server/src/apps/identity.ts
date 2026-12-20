import { randomBytes, randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "../db/index.ts";
import { config } from "../env.ts";
import { ApiError } from "../lib/errors.ts";
import { rolesFresh } from "../services/roles.ts";
import { toPublicUser, type Principal } from "../services/devices.ts";
import type { Telegram } from "./telegram.ts";

/** Persisted Telegram connection, including the encrypted token. */
export type Connection = typeof schema.chatApp.$inferSelect;

const challenges = new Map<string, { app: string; sender: string; expires: number; message: Telegram.Message; account?: string }>();
const links = schema.chatLink;
const methods = {
  async allowed(app: Connection, user: string) {
    if (app.userIds.includes(user)) return true;
    if (!app.directoryGroupIds.length) return !app.userIds.length;
    const members = schema.directoryGroupMember;
    return !!(await getDb().query.directoryGroupMember.findFirst({
      where: and(eq(members.userId, user), inArray(members.groupId, app.directoryGroupIds)),
    }));
  },
  async permitted(app: Connection, sender: string, user: string) {
    if (app.owner && app.owner !== sender) return false;
    if (!(await methods.allowed(app, user))) return false;
    if (!app.parentId) return true;
    const parent = await getDb().query.chatApp.findFirst({ where: eq(schema.chatApp.id, app.parentId) });
    return !!parent && methods.allowed(parent, user);
  },
  issue(app: string, sender: string, message: Telegram.Message, account?: string) {
    for (const [key, item] of challenges) {
      if (item.expires < Date.now() || (item.app === app && item.sender === sender)) challenges.delete(key);
    }
    if (challenges.size >= 2000) throw new ApiError("rate_limit", "Too many pending requests");
    const id = randomBytes(24).toString("hex");
    challenges.set(id, { app, sender, message, account, expires: Date.now() + 600000 });
    return id;
  },
};

/** Authorize with the existing web session and finish only from the original Telegram sender. */
export const identity = {
  start(app: Connection, sender: string, message: Telegram.Message) {
    const key = methods.issue(app.id, sender, message);
    const url = new URL(config().publicUrl + "/device");
    // Telegram rejects single-label hosts in inline buttons. Keep the configured origin for browser cookies.
    if (url.protocol === "http:" && url.hostname === "localhost") url.hostname = "127.0.0.1";
    url.searchParams.set("return", "/telegram/" + key);
    return url.href;
  },
  async approve(id: string, p: Principal) {
    const item = challenges.get(id);
    if (!item || item.account || item.expires <= Date.now()) return;
    const app = await getDb().query.chatApp.findFirst({ where: eq(schema.chatApp.id, item.app) });
    if (!app || !(await methods.permitted(app, item.sender, p.user.id)) || !challenges.delete(id)) return;
    const code = methods.issue(app.id, item.sender, item.message, p.user.id);
    const account = await getDb().query.user.findFirst({ where: eq(schema.user.id, p.user.id), columns: { locale: true } });
    return { url: "https://t.me/" + app.username + "?start=" + code, locale: account?.locale || "en" };
  },
  async finish(app: Connection, sender: string, id: string) {
    const item = challenges.get(id);
    if (!item?.account || item.app !== app.id || item.sender !== sender || item.expires <= Date.now()) return;
    challenges.delete(id);
    if (!(await methods.permitted(app, sender, item.account))) return;
    await identity.bind(app.id, sender, item.account);
    return item.message;
  },
  async bind(appId: string, sender: string, userId: string) {
    const bound = await getDb()
      .insert(links)
      .values({ id: randomUUID(), sender, appId, userId })
      .onConflictDoUpdate({ target: [links.appId, links.sender], set: { active: true }, setWhere: eq(links.userId, userId) })
      .returning({ id: links.id });
    if (!bound.length) throw new ApiError("permission", "Telegram account already linked");
  },
  async resolve(app: Connection, sender: string) {
    await rolesFresh();
    const link = await getDb().query.chatLink.findFirst({ where: and(eq(links.appId, app.id), eq(links.sender, sender)) });
    if (!link?.active) return;
    const account = await getDb().query.user.findFirst({ where: eq(schema.user.id, link.userId) });
    if (!account || account.banned || !(await methods.permitted(app, sender, link.userId))) throw new ApiError("permission", "Access denied");
    return { link, locale: account.locale, principal: { user: toPublicUser(account), via: "session" } satisfies Principal };
  },
  async logout(app: Connection, sender: string) {
    await getDb()
      .update(links)
      .set({ active: false })
      .where(and(eq(links.appId, app.id), eq(links.sender, sender)));
    for (const [key, item] of challenges) if (item.sender === sender && item.app === app.id) challenges.delete(key);
  },
  async forget(app: Connection, sender: string) {
    await getDb()
      .delete(links)
      .where(and(eq(links.appId, app.id), eq(links.sender, sender)));
    for (const [key, item] of challenges) if (item.sender === sender && item.app === app.id) challenges.delete(key);
  },
  async locale(p: Principal, locale: string) {
    if (!["ru", "en", "zh-Hans"].includes(locale)) throw new ApiError("invalid_request", "Unsupported language");
    await getDb().update(schema.user).set({ locale }).where(eq(schema.user.id, p.user.id));
  },
};
