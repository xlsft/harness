import { expect, test, vi } from "vitest";
import { Bot } from "../src/apps/telegram.ts";

test("widget diagnostics only expose Telegram error codes", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const request = vi.spyOn(globalThis, "fetch");
  try {
    const bot = new Bot("123:" + "a".repeat(36), true);
    for (const [description, reason] of [
      ["Bad Request: WIDGET_INVALID", "WIDGET_INVALID"],
      ["Bad Request: BUTTON_URL_INVALID https://example.org/device?return=secret", "unknown"],
    ]) {
      request.mockResolvedValueOnce(Response.json({ ok: false, description }, { status: 400 }));
      await expect(bot.call("sendWidget", {})).rejects.toMatchObject({ upstreamStatus: 400 });
      expect(warn).toHaveBeenLastCalledWith("[chat apps] Telegram rejected widget", 400, reason);
    }
  } finally {
    request.mockRestore();
    warn.mockRestore();
  }
});
