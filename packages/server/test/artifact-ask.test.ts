import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { ARTIFACT_ASK_SCRIPT } from "../src/http/artifact-ask.ts";
import { injectHarness } from "../src/services/artifact-script.ts";

it("offers selected content only from the displayed sandbox and opens a draft on request", () => {
  const listen = vi.fn();
  const page = { dataset: { session: "editor-3" }, contentWindow: {}, addEventListener: vi.fn(), src: "https://example.org/content?version=3" };
  const ask = { hidden: true, onclick: () => {} };
  const askPage = { onclick: () => {} };
  const elements = { page, askPage, ask, title: { textContent: "Sales" } };
  const location = { pathname: "/artifact/art_1", href: "" };
  runInNewContext(ARTIFACT_ASK_SCRIPT, {
    get: (id: keyof typeof elements) => elements[id] ?? {}, closeMenus: vi.fn(), document: { querySelector: () => null },
    history: {}, location, URL, URLSearchParams, window: { addEventListener: listen },
  });
  const message = listen.mock.calls[0]![1];
  const data = { type: "harness:selection", text: "Revenue\n20 USD" };
  message({ data, origin: "null", source: {} });
  expect(ask.hidden).toBe(true);
  message({ data, origin: "null", source: page.contentWindow });
  expect(ask.hidden).toBe(false);
  expect(location.href).toBe("");
  ask.onclick();
  const link = new URL(location.href);
  expect(link.protocol).toBe("harness:");
  expect(link.host).toBe("session");
  expect(link.pathname).toBe("/editor-3");
  expect(link.searchParams.get("prompt")).toContain("art_1 · v3 · Sales\n> Revenue\n> 20 USD");
  page.dataset.session = "editor-1";
  page.src = "https://example.org/content?version=1";
  askPage.onclick();
  expect(new URL(location.href).pathname).toBe("/editor-1");
  expect(new URL(location.href).searchParams.get("prompt")).toContain("art_1 · v1");
});

it("installs the SDK before author scripts and targets only its trusted viewer", () => {
  const html = injectHarness("<!doctype html><head><script>start()</script></head>", {
    id: "art_1", base: "https://example.org/api/artifacts/art_1/data", mode: "remote", visibility: "shared", token: "token",
  });
  expect(html.indexOf("window.harness")).toBeLessThan(html.indexOf("start()"));
  const parent = { postMessage: vi.fn() };
  const window = runInNewContext(html.split("<script>")[1]!.split("</script>")[0] + ";window", {
    window: {}, document: { addEventListener: vi.fn() }, parent, URL,
  });
  expect(window.harness.askAgent("Explain 20 USD")).toBe(true);
  expect(parent.postMessage).toHaveBeenCalledWith({ type: "harness:ask", text: "Explain 20 USD" }, "https://example.org");
});

it("omits the agent API and selection listener from public pages while keeping storage", () => {
  const html = injectHarness("<head></head>", {
    id: "art_1", base: "https://example.org/api/artifacts/art_1/data", mode: "remote", visibility: "public", token: "token",
  });
  const window = runInNewContext(html.split("<script>")[1]!.split("</script>")[0] + ";window", { window: {} });
  expect(window.harness.askAgent).toBeUndefined();
  expect(window.harness.db.get).toBeTypeOf("function");
  expect(html).not.toContain("selectionchange");
});
