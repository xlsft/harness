import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { ARTIFACT_ASK_SCRIPT } from "../src/http/artifact-ask.ts";
import { injectHarness } from "../src/services/artifact-script.ts";

it("offers selected content only from the displayed sandbox and opens a draft on request", () => {
  const listen = vi.fn();
  const page = { contentWindow: {}, addEventListener: vi.fn(), src: "https://example.org/content?version=3" };
  const question = { showModal: vi.fn() };
  const draft = { value: "", focus: vi.fn(), setSelectionRange: vi.fn() };
  const ask = { hidden: true, onclick: () => {} };
  const elements = { page, question, draft, ask, title: { textContent: "Sales" } };
  const location = { pathname: "/api/artifacts/art_1/view", href: "" };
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
  expect(question.showModal).not.toHaveBeenCalled();
  ask.onclick();
  expect(draft.value).toContain("art_1 · v3 · Sales\n> Revenue\n> 20 USD");
  expect(location.href).toBe("");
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
