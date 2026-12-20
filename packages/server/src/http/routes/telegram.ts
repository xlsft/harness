import { defineHandler } from "h3";
import { connections } from "../../apps/connections.ts";
import { identity } from "../../apps/identity.ts";
import { esc, resultPage } from "../result-page.ts";
import { errorResponse, getPrincipal, param } from "../util.ts";

export default defineHandler(async (event) => {
  try {
    if (event.req.method === "POST") {
      const accepted = await connections.webhook(param(event, "id"), event.req.headers.get("x-telegram-bot-api-secret-token"), event.req);
      return new Response(null, { status: accepted ? 200 : 403 });
    }
    const p = await getPrincipal(event);
    const url = p?.via === "session" && (await identity.approve(param(event, "code"), p));
    if (!url) return resultPage(false, "Telegram", "Access denied or link expired.", 403);
    return resultPage(true, "Telegram", "Confirm this connection in your Telegram chat.", 200, '<p><a href="' + esc(url) + '">Open Telegram</a></p>');
  } catch (error) {
    return errorResponse(error);
  }
});
