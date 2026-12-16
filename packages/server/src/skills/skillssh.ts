import { findListing, searchCatalog } from "./catalog.ts";
import { githubSnapshot } from "./github.ts";
import { SkillSearchError } from "./error.ts";
export { SkillSearchError };

export interface ExternalAudit {
  provider: string;
  status: string;
  summary: string;
  auditedAt: string;
  riskLevel: string;
}

export interface ExternalSkillView {
  id: string;
  name: string;
  slug: string;
  source: string;
  installs: bigint;
  url: string;
  audits: ExternalAudit[];
}

export interface SkillSnapshot {
  skill: ExternalSkillView;
  hash: string;
  files: { path: string; contents: string }[];
}

const ID = /^[\w.@-]+(\/[\w.@-]+){1,2}$/;

function checkId(id: string): void {
  if (!ID.test(id) || id.includes("..")) throw new SkillSearchError("that isn't a skill's id", "invalid");
}

function clampLimit(limit: number): number {
  return limit > 0 ? Math.min(limit, 200) : 50;
}

const DETAIL_TTL_MS = 60 * 60_000;
const MAX_SNAPSHOTS = 16;
const snapshots = new Map<string, { at: number; value: SkillSnapshot }>();

/** Search the bundled index by name or repository, up to the requested limit. */
export async function searchSkills(query: string, limit: number, signal?: AbortSignal): Promise<ExternalSkillView[]> {
  signal?.throwIfAborted();
  const q = query.trim();
  if (q.length < 2) throw new SkillSearchError("a search needs at least two characters", "invalid");
  return searchCatalog(q, clampLimit(limit));
}

/** Return the most installed skills in the bundled index. */
export async function curatedSkills(limit: number, signal?: AbortSignal): Promise<ExternalSkillView[]> {
  signal?.throwIfAborted();
  return searchCatalog("", clampLimit(limit));
}

/** Resolve a listed ID to revision-checked GitHub files for review and installation. */
export async function skillSnapshot(id: string, signal?: AbortSignal): Promise<SkillSnapshot> {
  signal?.throwIfAborted();
  checkId(id);
  const hit = snapshots.get(id);
  if (hit && Date.now() - hit.at < DETAIL_TTL_MS) return hit.value;
  const entry = await findListing(id);
  if (!entry) throw new SkillSearchError("Skill not found in the bundled catalog.", "not_found");
  const value = await githubSnapshot(entry.skill, signal, entry.pin);
  snapshots.delete(id);
  if (snapshots.size >= MAX_SNAPSHOTS) snapshots.delete(snapshots.keys().next().value!);
  snapshots.set(id, { at: Date.now(), value });
  return value;
}
