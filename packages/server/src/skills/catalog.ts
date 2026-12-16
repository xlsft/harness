import type { ExternalSkillView } from "./skillssh.ts";

type Listing = { id: string; installs: number; name?: string; folder?: string; commit?: string };

const OPENAI_PREFIX = "openai/plugins/";

function mergePlugins(entries: Listing[], folders: string[], commit: string) {
  const byId = new Map(entries.map(item => [item.id, item]));
  // The submodule owns the revision and paths. Keep only matching snapshot counts.
  const counts = new Map<string, number>();
  for (const [id, item] of byId) {
    if (!id.startsWith(OPENAI_PREFIX)) continue;
    counts.set(id, item.installs);
    byId.delete(id);
  }
  const names = new Map<string, number>();
  for (const folder of folders) {
    const slug = folder.split("/").at(-1)!;
    names.set(slug, (names.get(slug) ?? 0) + 1);
  }
  for (const folder of folders) {
    const [, plugin, , ...parts] = folder.split("/");
    const slug = parts.at(-1)!;
    const unique = names.get(slug) === 1;
    const id = OPENAI_PREFIX + (unique ? slug : [plugin, ...parts].join("-"));
    if (byId.get(id)?.folder) throw new Error("Duplicate plugin skill: " + id);
    byId.set(id, { id, folder, commit, installs: counts.get(id) ?? 0 });
  }
  return [...byId.values()];
}

async function loadIndex() {
  const { default: data } = await import("./skills-sh.json", { with: { type: "json" } });
  const { default: plugins } = await import("./openai-plugins.json", { with: { type: "json" } });
  const entries = mergePlugins(data, plugins.folders, plugins.commit);
  const sorted = entries.sort((a, b) => b.installs - a.installs);
  const rows = sorted.map(item => ({ item, key: (item.id + " " + (item.name ?? "") + " " + (item.folder ?? "")).toLowerCase() }));
  return { rows, byId: new Map(sorted.map(item => [item.id, item])) };
}

let index: ReturnType<typeof loadIndex> | undefined;

function view(item: Listing): ExternalSkillView {
  const at = item.id.lastIndexOf("/");
  const slug = item.id.slice(at + 1);
  return { id: item.id, slug, name: item.name || slug, source: item.id.slice(0, at),
    installs: BigInt(item.installs), url: "https://github.com/" + item.id.slice(0, at) + (item.folder ? "/tree/" + item.commit + "/" + item.folder : ""), audits: [] };
}

/** Find a public GitHub source by its exact catalog ID before fetching any files. */
export async function findListing(id: string): Promise<{ skill: ExternalSkillView; pin?: { commit: string; folder: string } } | undefined> {
  const entry = (await (index ??= loadIndex())).byId.get(id);
  return entry && { skill: view(entry), pin: entry.folder && entry.commit ? { folder: entry.folder, commit: entry.commit } : undefined };
}

/** Search bundled names and repositories, preferring exact slug matches and then install counts. */
export async function searchCatalog(query: string, limit: number): Promise<ExternalSkillView[]> {
  const { rows } = await (index ??= loadIndex());
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const suffix = "/" + words.join("-");
  const matches: Listing[] = [];
  const exact: Listing[] = [];
  for (const { item, key } of rows) {
    if (!words.every(word => key.includes(word))) continue;
    if (words.length && item.id.toLowerCase().endsWith(suffix)) exact.push(item);
    else if (matches.length < limit) matches.push(item);
    if (exact.length >= limit || (!words.length && matches.length >= limit)) break;
  }
  return [...exact, ...matches].slice(0, limit).map(view);
}
