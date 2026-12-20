import { create } from "@bufbuild/protobuf";
import sharp from "sharp";
import { createSignInCard } from "../src/apps/signin.ts";
import { ServerBrandingSchema } from "../src/gen/harness/auth/v1/directory_pb.ts";
import { expect, test, vi } from "vitest";
import { telegramReturnPage } from "../src/http/telegram-return.ts";
import { Bot } from "../src/apps/telegram.ts";

test("widget diagnostics only expose Telegram error codes", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const request = vi.spyOn(globalThis, "fetch");
  try {
    const bot = new Bot("123:" + "a".repeat(36), true);
    for (const [description, reason] of [
      ["Bad Request: WIDGET_INVALID", "WIDGET_INVALID"],
      ["Bad Request: INPUT_MEDIA_WIDGET_NOT_ALLOWED", "INPUT_MEDIA_WIDGET_NOT_ALLOWED"],
      ["Bad Request: INPUT_MEDIA_WIDGET_HTML_INVALID", "INPUT_MEDIA_WIDGET_HTML_INVALID"],
      ["Bad Request: INPUT_MEDIA_WIDGET_INVALID https://example.org/device?return=secret", "unknown"],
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

test("sign-in artwork uses the saved theme and matching short logo in both delivery modes", async () => {
  const logo = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#ff0000" } }).webp({ lossless: true }).toBuffer();
  const brand = create(ServerBrandingSchema, {
    darkTheme: "server-blue-dark",
    lightTheme: "macos-light",
    customThemes: [JSON.stringify({ id: "server-blue-dark", kind: "dark", tokens: { ground: "#123456" } })],
    darkShortLogo: "data:image/webp;base64," + logo.toString("base64"),
  });
  const card = await createSignInCard(brand);
  expect(card.html).toContain('fill="#123456"');
  expect(card.html).toContain('rx="12"');
  expect(card.html.match(/<image /g)).toHaveLength(1);
  const { data, info } = await sharp(await card.photo()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixel = (x: number, y: number) => data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3).toString("hex");
  expect(pixel(180, 108)).toBe("ff0000");
  expect(pixel(12, 12)).toBe("123456");
  expect(pixel(40, 45)).toBe("123456");
  brand.logoDataUrl = brand.darkShortLogo;
  brand.darkShortLogo = "";
  expect((await createSignInCard(brand)).html.match(/<image /g)).toHaveLength(2);
});

test("Telegram handoff shows server logos and colors with a localized manual link", async () => {
  const brand = create(ServerBrandingSchema, {
    name: "A & B",
    logoHeight: 20,
    lightShortLogo: "data:image/png;base64,AAAA",
    darkLongLogo: "data:image/png;base64,BBBB",
    darkTheme: "server-test",
    customThemes: [JSON.stringify({ id: "server-test", kind: "dark", tokens: { ground: "#123456", accent: "#00ff00" } })],
  });
  const response = telegramReturnPage(brand, "ru", "https://t.me/HarnessBot?start=1234");
  const page = await response.text();
  expect(page).toContain('lang="ru"');
  expect(page).toContain("Открыть Telegram");
  expect(page).toContain("A &amp; B");
  expect(page).toContain(brand.darkLongLogo);
  expect(page).toContain(brand.lightShortLogo);
  expect(page).toContain("--color-ground:#123456");
  expect(page).toContain("--color-accent:#00ff00");
  const nonce = response.headers.get("content-security-policy")?.match(/script-src 'nonce-([^']+)'/)?.[1];
  expect(nonce).toBeTruthy();
  expect(page).toContain(`<script nonce="${nonce}">`);
});
