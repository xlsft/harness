import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { githubSnapshot } from "../src/skills/github.ts";

const skill = { id: "owner/project/foo", name: "foo", slug: "foo", source: "owner/project", installs: 2n, url: "", audits: [] };
const commit = "a".repeat(40);
const content = "# Example";
const sha = createHash("sha1").update("blob 9\0" + content).digest("hex");
const entry = { type: "blob", path: "skills/foo/SKILL.md", mode: "100644", size: 9, sha };

function stubRepository(tree: typeof entry[]) {
  const read = vi.fn(async (url: string, options: RequestInit) => {
    expect(options.redirect).toBe("error");
    expect(new Headers(options.headers).has("Authorization")).toBe(false);
    if (url.endsWith("/commits/HEAD")) return new Response(commit);
    if (url.endsWith("/git/trees/" + commit + "?recursive=1")) return Response.json({ tree });
    expect(url).toBe("https://raw.githubusercontent.com/owner/project/" + commit + "/skills/foo/SKILL.md");
    return new Response(content);
  });
  vi.stubGlobal("fetch", read);
  return read;
}

afterEach(() => { vi.unstubAllGlobals(); });

it("only reads the selected directory at the resolved commit", async () => {
  const read = stubRepository([entry, { ...entry, path: "skills/other/SKILL.md" }]);
  expect(await githubSnapshot(skill)).toMatchObject({ hash: commit, files: [{ path: "SKILL.md", contents: content }] });
  expect(read).toHaveBeenCalledTimes(3);
});

it("refuses ambiguous roots, links and oversized trees before downloading", async () => {
  for (const other of [{ path: "other/foo/SKILL.md" }, { mode: "120000" }, { size: 9 << 20 }, { path: "skills/foo/../outside" }]) {
    const read = stubRepository([entry, { ...entry, path: "skills/foo/script", ...other }]);
    await expect(githubSnapshot(skill)).rejects.toThrow();
    expect(read).toHaveBeenCalledTimes(2);
  }
});

it("rejects content that differs from the Git tree", async () => {
  stubRepository([{ ...entry, sha: "0".repeat(40) }]);
  await expect(githubSnapshot(skill)).rejects.toMatchObject({ kind: "invalid" });
});
