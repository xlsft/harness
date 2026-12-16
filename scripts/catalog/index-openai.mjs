// Generate metadata from committed paths only. No plugin code is read or executed.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../../", import.meta.url);
const cwd = fileURLToPath(new URL("third_party/openai-plugins/", root));
const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
if (git("rev-parse", "--show-prefix")) throw new Error("Initialize the openai-plugins submodule first");
const commit = git("rev-parse", "HEAD");
const paths = new Set(git("ls-tree", "-r", "--name-only", commit, "plugins").split("\n"));
const folders = [];
for (const path of paths) {
  const match = /^plugins\/([\w.-]+)\/skills\/([\w./-]+)\/SKILL\.md$/.exec(path);
  if (!match || !paths.has(`plugins/${match[1]}/.codex-plugin/plugin.json`)) continue;
  folders.push(path.slice(0, -"/SKILL.md".length));
}
if (!folders.length) throw new Error("No OpenAI plugin skills found");
const output = new URL("packages/server/src/skills/openai-plugins.json", root);
writeFileSync(output, JSON.stringify({ commit, folders }, null, 2) + "\n");
console.log(`Indexed ${folders.length} skills at ${commit}`);
