import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { searchSkills, skillSnapshot } from "../src/skills/skillssh.ts";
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

it("resolves OpenAI skills from the pinned submodule without following HEAD", async () => {
  const id = "openai/plugins/google-sheets";
  const folder = "plugins/google-drive/skills/google-sheets";
  const results = await searchSkills("openai/plugins google-sheets", 20);
  expect(results.filter(item => item.id === id)).toHaveLength(1);
  const revision = results.find(item => item.id === id)!.url.split("/tree/")[1]!.split("/")[0];
  expect(revision).toMatch(/^[a-f0-9]{40}$/);
  const read = vi.fn(async (url: string) => {
    if (url === "https://api.github.com/repos/openai/plugins/git/trees/" + revision + "?recursive=1") {
      return Response.json({ tree: [
        { ...entry, path: folder + "/SKILL.md" },
        { ...entry, path: folder + "/assets/google-sheets.png" },
        { ...entry, path: "examples/google-sheets/SKILL.md" },
      ] });
    }
    expect(url).toBe("https://raw.githubusercontent.com/openai/plugins/" + revision + "/" + folder + "/SKILL.md");
    return new Response(content);
  });
  vi.stubGlobal("fetch", read);
  for (let i = 0; i < 2; i++) {
    expect(await skillSnapshot(id)).toMatchObject({ hash: revision, files: [{ path: "SKILL.md", contents: content }] });
  }
  expect(read).toHaveBeenCalledTimes(2);
});
