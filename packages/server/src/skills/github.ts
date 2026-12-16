import { createHash } from "node:crypto";
import { harnessFetch } from "../lib/user-agent.ts";
import type { ExternalSkillView, SkillSnapshot } from "./skillssh.ts";
import { SkillSearchError } from "./error.ts";

const MAX_FILES = 256;
const MAX_BYTES = 8 << 20;
const MAX_TREE_BYTES = 16 << 20;
type Entry = { path: string; type: string; mode: string; size: number; sha: string };

async function download(url: string, limit: number, signal: AbortSignal, accept = "application/json") {
  const response = await harnessFetch(url, { signal, redirect: "error", headers: { Accept: accept } });
  if (!response.ok || !response.body) throw new SkillSearchError("GitHub could not provide this skill.", response.status === 404 ? "not_found" : "unavailable");
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const bytes of response.body) {
    length += bytes.byteLength;
    if (length > limit) throw new SkillSearchError("The skill exceeds the download limit.", "invalid");
    chunks.push(Buffer.from(bytes));
  }
  return Buffer.concat(chunks);
}

function selectFiles(tree: Entry[], skill: ExternalSkillView, folder?: string) {
  const locations = folder ? tree.filter(entry => entry.path === folder + "/SKILL.md") : tree.filter(entry => entry.path.endsWith("/" + skill.slug + "/SKILL.md") || entry.path === skill.slug + "/SKILL.md");
  if (!folder && locations.length === 0 && tree.some(entry => entry.path === "SKILL.md")) {
    if (!tree.some(entry => entry.path.endsWith("/SKILL.md"))) locations.push(tree.find(entry => entry.path === "SKILL.md")!);
  }
  if (locations.length !== 1) throw new SkillSearchError("Could not identify a unique skill folder in this repository.", "not_found");
  const prefix = locations[0]!.path.slice(0, -"SKILL.md".length);
  // Codex launcher icons are outside the text-only SkillFile contract. Keep skill resources intact.
  const files = tree.filter(entry => {
    if (!entry.path.startsWith(prefix) || entry.type === "tree") return false;
    if (!folder) return true;
    const relative = entry.path.slice(prefix.length);
    return relative !== "agents/openai.yaml" && relative !== "assets/" + skill.slug + ".png" && relative !== "assets/" + skill.slug + "-small.png";
  });
  let total = 0;
  for (const file of files) {
    if (file.type !== "blob" || !["100644", "100755"].includes(file.mode) || !Number.isSafeInteger(file.size) || file.size < 0 ||
        file.path.includes("\\") || file.path.split("/").some(part => !part || part === "." || part === ".." || part.toLowerCase() === ".git")) {
      throw new SkillSearchError("The skill contains an unsupported path or file.", "invalid");
    }
    total += file.size;
  }
  if (!files.length || files.length > MAX_FILES || total > MAX_BYTES) throw new SkillSearchError("The skill exceeds the install limit.", "invalid");
  return { prefix, files };
}

/** Fetch text files from one immutable revision and verify each Git blob before returning a reviewable snapshot. */
export async function githubSnapshot(skill: ExternalSkillView, signal?: AbortSignal, pin?: { commit: string; folder: string }): Promise<SkillSnapshot> {
  const stop = new AbortController();
  const timeout = AbortSignal.timeout(30_000);
  const active = AbortSignal.any([stop.signal, timeout, ...(signal ? [signal] : [])]);
  try {
    const api = "https://api.github.com/repos/" + skill.source;
    const commit = pin?.commit ?? (await download(api + "/commits/HEAD", 128, active, "application/vnd.github.sha")).toString().trim();
    if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error("Invalid commit");
    const tree = JSON.parse((await download(api + "/git/trees/" + commit + "?recursive=1", MAX_TREE_BYTES, active)).toString());
    if (tree.truncated || !Array.isArray(tree.tree)) throw new Error("Incomplete repository tree");
    const { prefix, files } = selectFiles(tree.tree, skill, pin?.folder);
    const result: SkillSnapshot = { skill, hash: commit, files: [] };
    let next = 0;
    async function worker() {
      while (next < files.length) {
        const index = next++;
        const file = files[index]!;
        const url = "https://raw.githubusercontent.com/" + skill.source + "/" + commit + "/" + file.path.split("/").map(encodeURIComponent).join("/");
        const data = await download(url, file.size, active, "*/*");
        const hash = createHash("sha1").update("blob " + data.length + "\0").update(data).digest("hex");
        if (hash !== file.sha || data.includes(0) || !data.equals(Buffer.from(data.toString()))) {
          throw new SkillSearchError("This skill contains binary or unverifiable files.", "invalid");
        }
        result.files[index] = { path: file.path.slice(prefix.length), contents: data.toString() };
      }
    }
    await Promise.all(Array.from({ length: Math.min(files.length, 4) }, worker));
    return result;
  } catch (cause) {
    stop.abort();
    signal?.throwIfAborted();
    if (cause instanceof SkillSearchError) throw cause;
    throw new SkillSearchError("Unable to load the skill from GitHub.", "unavailable");
  }
}
