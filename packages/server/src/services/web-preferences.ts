import { Scope } from "../gen/harness/common/v1/scope_pb.ts";
import { DocumentKind } from "../gen/harness/sync/v1/sync_pb.ts";
import { ApiError } from "../lib/errors.ts";
import type { Principal } from "./devices.ts";
import { getDocument, putDocument, rowFiles, type DocRef } from "./sync.ts";

const SETTINGS = { scope: Scope.USER, kind: DocumentKind.SETTINGS, key: "user", projectKey: "" };
const MEMORY = { scope: Scope.PROJECT, kind: DocumentKind.MEMORY, key: "user", projectKey: "harness.invalid/web-chat" };
const MEMORY_LIMIT = 16384;

async function read(p: Principal, ref: DocRef) {
  try {
    return await getDocument(p, { ref });
  } catch (error) {
    if (!(error instanceof ApiError && error.type === "not_found")) throw error;
    return undefined;
  }
}

/** Read or merge the account fields supported by the browser, preserving device-managed keys. */
export async function webPreferences(p: Principal, patch?: Record<string, unknown>) {
  const doc = await read(p, SETTINGS);
  const settings = JSON.parse(doc?.content ?? "{}");
  if (patch) {
    Object.assign(settings, patch);
    const result = await putDocument(p, { ref: SETTINGS, content: JSON.stringify(settings), files: [], baseVersion: doc?.version ?? 0, source: "web", targetRoles: [] });
    if ("conflict" in result) throw new ApiError("conflict", "Settings changed. Reload and retry.");
  }
  return {
    autoMemoryEnabled: settings.autoMemoryEnabled !== false,
    compactIdleSessions: settings.compactIdleSessions !== false,
    autoCompactPct: settings.autoCompactPct ?? 95,
    deferBuiltinTools: settings.deferBuiltinTools !== false,
    imageModel: settings.imageModel ?? "",
    modelTuning: { speedTier: settings.speedTier ?? "", cacheTtl: settings.cacheTtl ?? "", advisorModel: settings.advisorModel ?? "" },
  };
}

/** Keep folderless chat notes isolated from every repository's automatic memory. */
export async function webMemory(p: Principal, edit?: { projectKey: string; name: string; content?: string }) {
  const doc = await read(p, MEMORY);
  let entries = doc ? rowFiles(doc) : [];
  if (edit) {
    const name = edit.name.trim().replace(/\.md$/, "");
    if (edit.projectKey !== MEMORY.projectKey || !/^[a-zA-Z0-9_-]{1,80}$/.test(name) || name.toLowerCase() === "memory") {
      throw new ApiError("invalid_request", "Invalid memory project or note name");
    }
    const path = name + ".md";
    entries = entries.filter((file) => file.path !== path);
    if (edit.content !== undefined) entries.push({ path, content: Buffer.from(edit.content), executable: false });
    if (entries.reduce((total, file) => total + file.content.length, 0) > MEMORY_LIMIT) throw new ApiError("invalid_request", "Chat memory exceeds 16 KiB");
  }
  const files = entries.map((file) => {
    const content = Buffer.from(file.content).toString();
    return { name: file.path, content, description: /^description:[ \t]*(.*)$/m.exec(content)?.[1] ?? "" };
  });
  const index = files.map((file) => `- [${file.name}](${file.name}) - ${file.description}\n`).join("");
  if (edit) {
    const result = await putDocument(p, { ref: MEMORY, content: index, files: entries, baseVersion: doc?.version ?? 0, source: "web", targetRoles: [] });
    if ("conflict" in result) throw new ApiError("conflict", "Notes changed. Reload and retry.");
  }
  return { projectKey: MEMORY.projectKey, current: true, index, files };
}
