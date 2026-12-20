import { expect, test } from "vitest";
import { resolveDelivery } from "../src/apps/connections.ts";

test("a webhook failure only triggers polling for the current owner and a pending delivery", () => {
  const url = "https://harness.example/api/apps/telegram/42";
  const info = { url, pending_update_count: 2, last_error_date: 100 };
  expect(resolveDelivery(info, url, 99)).toBe("poll");
  expect(resolveDelivery(info, url, 101)).toBe("webhook");
  expect(resolveDelivery({ ...info, pending_update_count: 0 }, url, 99)).toBe("webhook");
  expect(resolveDelivery({ ...info, url: "" }, url, 99)).toBe("poll");
  expect(resolveDelivery(info, "https://other.example", 99)).toBe("foreign");
});
