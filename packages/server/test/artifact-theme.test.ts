import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { ARTIFACT_THEME_SCRIPT } from "../src/http/artifact-theme.ts";

it("accepts only toolbar presentation values and cleans the embedded URL", () => {
  const setProperty = vi.fn();
  const replaceState = vi.fn();
  const style = { setProperty, colorScheme: "" };
  const location = { pathname: "/api/artifacts/a/view", search: "", hash: "" };
  const apply = () => runInNewContext(ARTIFACT_THEME_SCRIPT, {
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
