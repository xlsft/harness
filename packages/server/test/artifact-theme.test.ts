import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { PAGE_THEME, PAGE_THEME_SCRIPT } from "../src/http/page-theme.ts";

it("accepts only toolbar presentation values and cleans the embedded URL", () => {
  const setProperty = vi.fn();
  const replaceState = vi.fn();
  const style = { setProperty, colorScheme: "" };
  const location = { pathname: "/api/artifacts/a/view", search: "", hash: "" };
  const apply = () => runInNewContext(PAGE_THEME_SCRIPT, {
    location, history: { replaceState }, document: { documentElement: { style } }, URLSearchParams, addEventListener: vi.fn(),
  });
  apply();
  expect(setProperty).not.toHaveBeenCalled();
  location.hash = "#harness-theme=scheme=light&ground=%23fafafa&accent=url(bad)&box=9px&font=system-ui&control=500px";
  apply();
  expect(style.colorScheme).toBe("light");
  expect(setProperty.mock.calls).toEqual([["--color-ground", "#fafafa"], ["--radius-box", "9px"], ["--font-sans", "system-ui"]]);
  expect(replaceState).toHaveBeenCalledWith(expect.anything(), "", location.pathname);
});

it("uses web appearance on direct navigation and carries desktop colors through device approval", () => {
  const style = { setProperty: vi.fn(), colorScheme: "" };
  const location = { pathname: "/device", search: "?return=/", hash: "" };
  const tab = new Map<string, string>();
  const apply = () => runInNewContext(PAGE_THEME_SCRIPT, {
    location, history: { replaceState: vi.fn() }, document: { documentElement: { style } }, URLSearchParams, addEventListener: vi.fn(),
    localStorage: { getItem: () => JSON.stringify({ kind: "light", vars: { "--color-ground": "#ffeedd", "--radius-control": "6px" } }) },
    sessionStorage: { getItem: (key: string) => tab.get(key), setItem: (key: string, value: string) => tab.set(key, value) },
  });
  apply();
  expect(style.colorScheme).toBe("light");
  expect(style.setProperty).toHaveBeenCalledWith("--color-ground", "#ffeedd");
  expect(style.setProperty).toHaveBeenCalledWith("--radius-control", "6px");
  location.search = "?code=1234";
  location.hash = "#harness-theme=scheme=dark&on-accent=%23111111";
  apply();
  location.hash = "";
  location.search = "";
  style.setProperty.mockClear();
  apply();
  expect(style.colorScheme).toBe("dark");
  expect(style.setProperty).toHaveBeenCalledWith("--color-on-accent", "#111111");
  expect([...tab.values()].join("")).not.toContain("1234");
});

it("provides Cyrillic-capable system fonts when the Harness fonts are unavailable", () => {
  const fonts = PAGE_THEME.match(/--font-sans:([^;]+);/)?.[1];
  expect(fonts).toMatch(/JetBrains Mono.*Menlo.*Consolas.*DejaVu Sans Mono.*system-ui/);
});
