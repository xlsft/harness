import type { ExternalSkillView } from "./skillssh.ts";

type Listing = { id: string; installs: number; name?: string };

async function loadIndex() {
  const { default: data } = await import("./skills-sh.json", { with: { type: "json" } });
  const entries: Listing[] = data;
  const sorted = entries.slice().sort((a, b) => b.installs - a.installs);
  const rows = sorted.map(item => ({ item, key: (item.id + " " + (item.name ?? "")).toLowerCase() }));
  return { rows, byId: new Map(sorted.map(item => [item.id, item])) };
}

let index: ReturnType<typeof loadIndex> | undefined;

function view(item: Listing): ExternalSkillView {
  const at = item.id.lastIndexOf("/");
  const slug = item.id.slice(at + 1);
  return { id: item.id, slug, name: item.name || slug, source: item.id.slice(0, at),
    installs: BigInt(item.installs), url: "https://github.com/" + item.id.slice(0, at), audits: [] };
}

/** Find a public GitHub source by its exact catalog ID before fetching any files. */
export async function findListing(id: string): Promise<ExternalSkillView | undefined> {
  const entry = (await (index ??= loadIndex())).byId.get(id);
  return entry && view(entry);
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
