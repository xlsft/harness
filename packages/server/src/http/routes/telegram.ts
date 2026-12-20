import { defineHandler } from "h3";
import { connections } from "../../apps/connections.ts";
import { identity } from "../../apps/identity.ts";
import { getBranding } from "../../services/branding.ts";
import { resultPage } from "../result-page.ts";
import { telegramReturnPage } from "../telegram-return.ts";
import { errorResponse, getPrincipal, param } from "../util.ts";

export default defineHandler(async (event) => {
  try {
    if (event.req.method === "POST") {
      const accepted = await connections.webhook(param(event, "id"), event.req.headers.get("x-telegram-bot-api-secret-token"), event.req);
      return new Response(null, { status: accepted ? 200 : 403 });
    }
    const p = await getPrincipal(event);
    if (p?.via !== "session") return resultPage(false, "Telegram", "Access denied or link expired.", 403);
    const approval = await identity.approve(param(event, "code"), p);
    const language = event.req.headers.get("accept-language")?.split(/[,;]/)[0] || "en";
    return telegramReturnPage(await getBranding(), approval?.locale || language, approval?.url);
  } catch (error) {
    return errorResponse(error);
  }
});
