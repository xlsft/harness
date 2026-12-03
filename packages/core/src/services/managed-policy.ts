/**
 * The organization's managed policy (harness.auth.v1.PolicyService): an admin-set settings layer in the org-scope POLICY
 * document "default", next to the permission mode and local model policies that already live there. It travels to clients
 * through their sync feed (settings level "policy", which always wins over user, project and local settings).
 *
 * Keys of the document:
 *   permissions.allow / ask / deny, allowManagedPermissionRulesOnly    enforced by clients (packages/client/settings)
 *   sandbox.enabled true, sandbox.allowOutside false                   enforced by clients
 *   allowedProviders, disablePersonalProviders                         enforced here too: the gateway serves only allowed models
 *   allowedMcpServers                                                  enforced here too: the catalog, proxy and stdio launches
 *   disablePersonalHosts, sandbox.enabled true                         enforced here too for always-on hosts (relay/hosts.ts)
 *   disableChatApps, disableRemoteStarts                               enforced here (chat apps, relay spawns); clients stop
 *                                                                      offering remote starts too
 *   disablePersonalChatBots                                            enforced here (chat/app.ts: personal Telegram bots)
 *   cloud.disabled / allowBypassPermissions / egressAllow / maxSessionsPerUser / maxSessionsPerGroup
 *                                                                      enforced here and by runners: cloud sessions (relay/cloud.ts)
 *   strictKnownMarketplaces, blockedMarketplaces, extraKnownMarketplaces, enabledPlugins
 *                                                                      enforced by clients (packages/client/plugins): plugins are a device's
 *   minimumClientVersion, maximumClientVersion                         clients warn outside them, and their updates stop at the maximum.
 *                                                                      Unlike HARNESS_MIN_CLIENT_VERSION, nothing is refused here
 * The server cannot be talked out of what it enforces itself, whatever a modified client does; permission rules and the
 * sandbox can only live on the client, because that is where commands run.
 */
import { and, eq, isNull } from "drizzle-orm";
import { ensureDb, getDb, schema } from "../db/index.ts";
import { Scope } from "../gen/harness/common/v1/scope_pb.ts";
import { DocumentKind } from "../gen/harness/sync/v1/sync_pb.ts";
import { ApiError } from "../lib/errors.ts";
import type { Principal, PublicUser } from "./devices.ts";
import { getDocument, putDocument, type DocRef, type DocRow } from "./sync.ts";

const POLICY_REF: DocRef = { scope: Scope.ORG, kind: DocumentKind.POLICY, key: "default", projectKey: "" };

type Json = Record<string, unknown>;

export interface ManagedPolicy {
  allow_rules: string[];
  ask_rules: string[];
  deny_rules: string[];
  managed_rules_only: boolean;
  sandbox_required: boolean;
  sandbox_outside_refused: boolean;
  restrict_providers: boolean;
  allowed_providers: string[];
  personal_providers_disabled: boolean;
  restrict_mcp_servers: boolean;
  allowed_mcp_servers: string[];
  restrict_plugin_sources: boolean;
  allowed_plugin_sources: string[];
  blocked_plugin_sources: string[];
  distributed_marketplaces: string[];
  distributed_plugins: string[];
  blocked_plugins: string[];
  restrict_skills: boolean;
  allowed_skills: string[];
  blocked_skills: string[];
  external_skill_search_disabled: boolean;
  personal_hosts_disabled: boolean;
  /** deferBuiltinTools: forced on or off for everyone; null or absent: each user chooses. */
  defer_builtin_tools?: boolean | null;
  /** disablePluginUi and disablePluginUiNetwork: plugins' panes and status-bar items, and their network (docs/design/plugin-ui.md). */
  plugin_ui_disabled: boolean;
  plugin_ui_network_disabled: boolean;
  chat_apps_disabled: boolean;
  remote_starts_disabled: boolean;
  personal_chat_bots_disabled: boolean;
  /** Best-of-N caps (docs/design/hosts.md, decision 29); 0: none. */
  max_attempts: number;
  max_parallel_attempts: number;
  attempt_budget_usd: number;
  cloud_disabled: boolean;
  cloud_bypass_permissions_allowed: boolean;
  cloud_egress_allow: string[];
  cloud_max_sessions_per_user: number;
  cloud_max_sessions_per_group: number;
  /** X.Y.Z, or "" for no bound. */
  min_client_version: string;
  max_client_version: string;
  release_channel: string;
}

const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
const positive = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === "string" && !!s.trim()).map((s) => s.trim()) : []);

/** A plugin source as one line of the form, from the object the settings format stores. A shape the form can't show reads as "". */
export function sourceToLine(v: unknown): string {
  if (!isObject(v)) return "";
  const ref = typeof v.ref === "string" && v.ref ? `#${v.ref}` : "";
  switch (v.source) {
    case "github":
      return typeof v.repo === "string" && !v.path ? v.repo + ref : "";
    case "git":
      return typeof v.url === "string" && !v.path ? v.url + ref : "";
    case "url":
      return typeof v.url === "string" ? v.url : "";
    case "file":
    case "directory":
      return typeof v.path === "string" ? v.path : "";
    case "hostPattern":
      return typeof v.hostPattern === "string" ? `host:${v.hostPattern}` : "";
    case "pathPattern":
      return typeof v.pathPattern === "string" ? `path:${v.pathPattern}` : "";
  }
  return "";
}

/** The settings format's object for one line of the form. */
export function lineToSource(line: string): Json {
  const text = line.trim();
  if (text.startsWith("host:")) return checkPattern({ source: "hostPattern", hostPattern: text.slice(5) }, text.slice(5));
  if (text.startsWith("path:")) return checkPattern({ source: "pathPattern", pathPattern: text.slice(5) }, text.slice(5));
  if (text.startsWith("/")) return text.endsWith(".json") ? { source: "file", path: text } : { source: "directory", path: text };
  const hash = text.lastIndexOf("#");
  const base = hash > 0 ? text.slice(0, hash) : text;
  const ref = hash > 0 ? { ref: text.slice(hash + 1) } : {};
  if (/^[A-Za-z0-9][\w.-]*\/(\*|[A-Za-z0-9][\w.-]*)$/.test(base)) return { source: "github", repo: base, ...ref };
  if (/^https?:\/\/\S+\.json$/.test(text)) return { source: "url", url: text };
  if (/^(https?|ssh|git|file):\/\/\S+$/.test(base) || /^[\w.-]+@[\w.-]+:\S+$/.test(base)) return { source: "git", url: base, ...ref };
  throw new ApiError("invalid_request", `Not a plugin source: ${text}`);
}

function checkPattern(out: Json, pattern: string): Json {
  try {
    new RegExp(pattern);
  } catch {
    throw new ApiError("invalid_request", `Not a regular expression: ${pattern}`);
  }
  return out;
}

/** An egress entry: a host or *.domain, optionally with a port (the sandbox proxy's syntax). */
const EGRESS_HOST = /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d{1,5})?$|^\[[0-9a-f:]+\](:\d{1,5})?$/;

const PLUGIN_ID = /^[A-Za-z0-9][\w.-]*@[A-Za-z0-9][\w.-]*$/;
const MARKET_NAME = /^[A-Za-z0-9][\w.-]*$/;

function sourceLines(v: unknown): string[] {
  return Array.isArray(v) ? v.map(sourceToLine).filter((s) => !!s) : [];
}

function skillFields(content: Json) {
  return {
    restrict_skills: Array.isArray(content.allowedSkills),
    allowed_skills: strings(content.allowedSkills),
    blocked_skills: strings(content.blockedSkills),
    external_skill_search_disabled: content.disableExternalSkillSearch === true,
  };
}

function versionFields(content: Json) {
  const v = (x: unknown) => (typeof x === "string" && VERSION.test(x.trim()) ? x.trim().replace(/^v/, "") : "");
  return { min_client_version: v(content.minimumClientVersion), max_client_version: v(content.maximumClientVersion), release_channel: content.releaseChannel === "prerelease" ? "prerelease" : "stable" };
}

/** A release version, as clients read it (selfupdate.Valid): X.Y.Z with an optional -prerelease, a leading v allowed. */
const VERSION = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z]+(\.[0-9A-Za-z]+)*)?$/;

/** Orders two versions that passed VERSION by their numbers; a pre-release before its release. */
export function compareVersions(a: string, b: string): number {
  const parse = (s: string) => {
    const [core, pre = ""] = s.replace(/^v/, "").split(/-(.*)/s);
    return { n: core!.split(".").map(Number), pre };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i]! - y.n[i]!;
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre < y.pre ? -1 : 1;
}

function pluginFields(content: Json) {
  const enabled = isObject(content.enabledPlugins) ? content.enabledPlugins : {};
  const extra = isObject(content.extraKnownMarketplaces) ? content.extraKnownMarketplaces : {};
  return {
    restrict_plugin_sources: Array.isArray(content.strictKnownMarketplaces),
    allowed_plugin_sources: sourceLines(content.strictKnownMarketplaces),
    blocked_plugin_sources: sourceLines(content.blockedMarketplaces),
    distributed_marketplaces: Object.entries(extra).flatMap(([name, m]) => {
      const line = isObject(m) ? sourceToLine(m.source) : "";
      return line ? [`${name}=${line}`] : [];
    }),
    distributed_plugins: Object.keys(enabled).filter((id) => enabled[id] === true),
    blocked_plugins: Object.keys(enabled).filter((id) => enabled[id] === false),
  };
}

const count = (v: unknown): number => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : 0);

function cloudFields(content: Json) {
  const c = isObject(content.cloud) ? content.cloud : {};
  return {
    cloud_disabled: c.disabled === true,
    cloud_bypass_permissions_allowed: c.allowBypassPermissions === true,
    cloud_egress_allow: strings(c.egressAllow),
    cloud_max_sessions_per_user: count(c.maxSessionsPerUser),
    cloud_max_sessions_per_group: count(c.maxSessionsPerGroup),
  };
}

/** The managed part of a POLICY document's content. */
export function managedOf(content: Json): ManagedPolicy {
  const perms = isObject(content.permissions) ? content.permissions : {};
  const sandbox = isObject(content.sandbox) ? content.sandbox : {};
  return {
    allow_rules: strings(perms.allow),
    ask_rules: strings(perms.ask),
    deny_rules: strings(perms.deny),
    managed_rules_only: content.allowManagedPermissionRulesOnly === true,
    sandbox_required: sandbox.enabled === true,
    sandbox_outside_refused: sandbox.allowOutside === false,
    restrict_providers: Array.isArray(content.allowedProviders),
    allowed_providers: strings(content.allowedProviders),
    personal_providers_disabled: content.disablePersonalProviders === true,
    restrict_mcp_servers: Array.isArray(content.allowedMcpServers),
    allowed_mcp_servers: strings(content.allowedMcpServers),
    personal_hosts_disabled: content.disablePersonalHosts === true,
    defer_builtin_tools: typeof content.deferBuiltinTools === "boolean" ? content.deferBuiltinTools : null,
    plugin_ui_disabled: content.disablePluginUi === true,
    plugin_ui_network_disabled: content.disablePluginUiNetwork === true,
    max_attempts: positive(content.maxAttempts),
    max_parallel_attempts: positive(content.maxParallelAttempts),
    attempt_budget_usd: positive(content.attemptBudgetUsd),
    ...cloudFields(content),
    ...pluginFields(content),
    ...skillFields(content),
    chat_apps_disabled: content.disableChatApps === true,
    remote_starts_disabled: content.disableRemoteStarts === true,
    personal_chat_bots_disabled: content.disablePersonalChatBots === true,
    ...versionFields(content),
  };
}

function setOrDelete(o: Json, key: string, value: unknown, on: boolean): void {
  if (on) o[key] = value;
  else delete o[key];
}

/** The document's content with the managed fields replaced; other keys stay. */
export function withManaged(content: Json, p: ManagedPolicy): Json {
  const next: Json = { ...content };
  const perms: Json = isObject(content.permissions) ? { ...content.permissions } : {};
  setOrDelete(perms, "allow", p.allow_rules, p.allow_rules.length > 0);
  setOrDelete(perms, "ask", p.ask_rules, p.ask_rules.length > 0);
  setOrDelete(perms, "deny", p.deny_rules, p.deny_rules.length > 0);
  setOrDelete(next, "permissions", perms, Object.keys(perms).length > 0);
  const sandbox: Json = isObject(content.sandbox) ? { ...content.sandbox } : {};
  setOrDelete(sandbox, "enabled", true, p.sandbox_required);
  setOrDelete(sandbox, "allowOutside", false, p.sandbox_outside_refused);
  setOrDelete(next, "sandbox", sandbox, Object.keys(sandbox).length > 0);
  setOrDelete(next, "allowManagedPermissionRulesOnly", true, p.managed_rules_only);
  setOrDelete(next, "allowedProviders", p.allowed_providers, p.restrict_providers);
  setOrDelete(next, "disablePersonalProviders", true, p.personal_providers_disabled);
  setOrDelete(next, "allowedMcpServers", p.allowed_mcp_servers, p.restrict_mcp_servers);
  setOrDelete(next, "disablePersonalHosts", true, p.personal_hosts_disabled);
  setOrDelete(next, "deferBuiltinTools", p.defer_builtin_tools, typeof p.defer_builtin_tools === "boolean");
  setOrDelete(next, "disablePluginUi", true, p.plugin_ui_disabled);
  setOrDelete(next, "disablePluginUiNetwork", true, p.plugin_ui_network_disabled);
  setOrDelete(next, "maxAttempts", p.max_attempts, p.max_attempts > 0);
  setOrDelete(next, "maxParallelAttempts", p.max_parallel_attempts, p.max_parallel_attempts > 0);
  setOrDelete(next, "attemptBudgetUsd", p.attempt_budget_usd, p.attempt_budget_usd > 0);
  const cloud: Json = isObject(content.cloud) ? { ...content.cloud } : {};
  setOrDelete(cloud, "disabled", true, p.cloud_disabled);
  setOrDelete(cloud, "allowBypassPermissions", true, p.cloud_bypass_permissions_allowed);
  setOrDelete(cloud, "egressAllow", p.cloud_egress_allow, p.cloud_egress_allow.length > 0);
  setOrDelete(cloud, "maxSessionsPerUser", p.cloud_max_sessions_per_user, p.cloud_max_sessions_per_user > 0);
  setOrDelete(cloud, "maxSessionsPerGroup", p.cloud_max_sessions_per_group, p.cloud_max_sessions_per_group > 0);
  setOrDelete(next, "cloud", cloud, Object.keys(cloud).length > 0);
  setOrDelete(next, "strictKnownMarketplaces", p.allowed_plugin_sources.map(lineToSource), p.restrict_plugin_sources);
  setOrDelete(next, "blockedMarketplaces", p.blocked_plugin_sources.map(lineToSource), p.blocked_plugin_sources.length > 0);
  const extra = Object.fromEntries(
    p.distributed_marketplaces.map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i), { source: lineToSource(l.slice(i + 1)) }];
    }),
  );
  setOrDelete(next, "extraKnownMarketplaces", extra, p.distributed_marketplaces.length > 0);
  const enabled: Json = {};
  for (const id of p.distributed_plugins) enabled[id] = true;
  for (const id of p.blocked_plugins) enabled[id] = false;
  setOrDelete(next, "enabledPlugins", enabled, Object.keys(enabled).length > 0);
  setOrDelete(next, "allowedSkills", p.allowed_skills, p.restrict_skills);
  setOrDelete(next, "blockedSkills", p.blocked_skills, p.blocked_skills.length > 0);
  setOrDelete(next, "disableExternalSkillSearch", true, p.external_skill_search_disabled);
  setOrDelete(next, "disableChatApps", true, p.chat_apps_disabled);
  setOrDelete(next, "disableRemoteStarts", true, p.remote_starts_disabled);
  setOrDelete(next, "disablePersonalChatBots", true, p.personal_chat_bots_disabled);
  setOrDelete(next, "minimumClientVersion", p.min_client_version, !!p.min_client_version);
  setOrDelete(next, "maximumClientVersion", p.max_client_version, !!p.max_client_version);
  setOrDelete(next, "releaseChannel", "prerelease", p.release_channel === "prerelease");
  return next;
}

/** A permission rule: a tool name, optionally with a specifier in parentheses. */
const RULE = /^[A-Za-z_][\w:*.-]*(\(.*\))?$/s;

export function cleanManaged(p: ManagedPolicy): ManagedPolicy {
  const list = (v: string[]) => [...new Set(strings(v))];
  const out: ManagedPolicy = {
    ...p,
    allow_rules: list(p.allow_rules),
    ask_rules: list(p.ask_rules),
    deny_rules: list(p.deny_rules),
    allowed_providers: list(p.allowed_providers),
    allowed_mcp_servers: list(p.allowed_mcp_servers),
    allowed_plugin_sources: list(p.allowed_plugin_sources),
    blocked_plugin_sources: list(p.blocked_plugin_sources),
    distributed_marketplaces: list(p.distributed_marketplaces),
    distributed_plugins: list(p.distributed_plugins),
    blocked_plugins: list(p.blocked_plugins),
    allowed_skills: list(p.allowed_skills),
    blocked_skills: list(p.blocked_skills),
    cloud_egress_allow: list(p.cloud_egress_allow ?? []).map((h) => h.toLowerCase()),
    cloud_disabled: !!p.cloud_disabled,
    cloud_bypass_permissions_allowed: !!p.cloud_bypass_permissions_allowed,
    cloud_max_sessions_per_user: p.cloud_max_sessions_per_user ?? 0,
    cloud_max_sessions_per_group: p.cloud_max_sessions_per_group ?? 0,
  };
  for (const h of out.cloud_egress_allow) {
    if (!EGRESS_HOST.test(h)) throw new ApiError("invalid_request", `Not a host like example.com, *.example.com or example.com:8443: ${h}`);
  }
  for (const [n, what] of [[out.cloud_max_sessions_per_user, "Cloud sessions per user"], [out.cloud_max_sessions_per_group, "Cloud sessions per group"]] as const) {
    if (!Number.isInteger(n) || n < 0 || n > 10_000) throw new ApiError("invalid_request", `${what} must be between 0 and 10000`);
  }
  for (const l of [...out.allowed_plugin_sources, ...out.blocked_plugin_sources]) lineToSource(l);
  for (const l of out.distributed_marketplaces) {
    const i = l.indexOf("=");
    if (i <= 0 || !MARKET_NAME.test(l.slice(0, i))) throw new ApiError("invalid_request", `Not name=source: ${l}`);
    lineToSource(l.slice(i + 1));
  }
  for (const id of [...out.distributed_plugins, ...out.blocked_plugins]) {
    if (!PLUGIN_ID.test(id)) throw new ApiError("invalid_request", `Not name@marketplace: ${id}`);
  }
  out.release_channel = p.release_channel === "prerelease" ? "prerelease" : "stable";
  out.min_client_version = (p.min_client_version ?? "").trim().replace(/^v/, "");
  out.max_client_version = (p.max_client_version ?? "").trim().replace(/^v/, "");
  for (const v of [out.min_client_version, out.max_client_version]) {
    if (v && !VERSION.test(v)) throw new ApiError("invalid_request", `Not a version (X.Y.Z): ${v}`);
  }
  if (out.min_client_version && out.max_client_version && compareVersions(out.min_client_version, out.max_client_version) > 0) {
    throw new ApiError("invalid_request", `The minimum client version ${out.min_client_version} is above the maximum ${out.max_client_version}`);
  }
  const both = out.distributed_plugins.find((id) => out.blocked_plugins.includes(id));
  if (both) throw new ApiError("invalid_request", `Both distributed and blocked: ${both}`);
  for (const r of [...out.allow_rules, ...out.ask_rules, ...out.deny_rules]) {
    if (!RULE.test(r)) throw new ApiError("invalid_request", `Not a permission rule: ${r}`);
  }
  if (out.max_attempts && (!Number.isInteger(out.max_attempts) || out.max_attempts < 2 || out.max_attempts > 5)) throw new ApiError("invalid_request", "maxAttempts is 2 to 5");
  if (out.max_parallel_attempts && (!Number.isInteger(out.max_parallel_attempts) || out.max_parallel_attempts < 1 || out.max_parallel_attempts > 5)) throw new ApiError("invalid_request", "maxParallelAttempts is 1 to 5");
  if (out.attempt_budget_usd < 0 || out.attempt_budget_usd > 10_000 || !Number.isFinite(out.attempt_budget_usd)) throw new ApiError("invalid_request", "attemptBudgetUsd is 0 to 10000");
  return out;
}

async function readDoc(p: Principal): Promise<DocRow | undefined> {
  try {
    return await getDocument(p, { ref: POLICY_REF });
  } catch (e) {
    if (e instanceof ApiError && e.type === "not_found") return undefined;
    throw e;
  }
}

function parse(row: DocRow | undefined): Json {
  if (!row) return {};
  try {
    const v: unknown = JSON.parse(row.content);
    return isObject(v) ? v : {};
  } catch {
    return {};
  }
}

export async function getManagedPolicy(p: Principal): Promise<{ policy: ManagedPolicy; updated_at: string }> {
  const row = await readDoc(p);
  return { policy: managedOf(parse(row)), updated_at: row?.updatedAt?.toISOString() ?? "" };
}

/** Admins only; the caller checks. Retries a concurrent write of the same document. */
export async function setManagedPolicy(p: Principal, input: ManagedPolicy): Promise<{ policy: ManagedPolicy; updated_at: string }> {
  const policy = cleanManaged(input);
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = await readDoc(p);
    const r = await putDocument(p, {
      ref: POLICY_REF,
      content: JSON.stringify(withManaged(parse(row), policy)),
      files: [],
      baseVersion: row?.version ?? 0,
      source: "admin:managed-policy",
      targetRoles: (row?.targetRoles as string[] | undefined) ?? [],
    }, "policy.write");
    if ("document" in r) return { policy: managedOf(parse(r.document)), updated_at: r.document.updatedAt.toISOString() };
  }
  throw new ApiError("conflict", "The policy changed concurrently; try again");
}

// --- what the server enforces ---------------------------------------------------------------------------

export interface ServerPolicy {
  /** Undefined: no restriction. */
  allowedProviders?: string[];
  personalProvidersDisabled: boolean;
  externalSkillSearchDisabled: boolean;
  allowedMcpServers?: string[];
  personalHostsDisabled: boolean;
  sandboxRequired: boolean;
  chatAppsDisabled: boolean;
  remoteStartsDisabled: boolean;
  personalChatBotsDisabled: boolean;
  /** Best-of-N caps; 0: none. The lowest of the documents wins. */
  maxAttempts: number;
  maxParallelAttempts: number;
  attemptBudgetUsd: number;
  cloud: {
    disabled: boolean;
    bypassPermissionsAllowed: boolean;
    /** Undefined: the defaults (registries and code hosts). */
    egressAllow?: string[];
    /** 0: no limit. */
    maxSessionsPerUser: number;
    maxSessionsPerGroup: number;
  };
}

const lowest = (a: number, b: number) => (a > 0 && b > 0 ? Math.min(a, b) : a || b);

const minLimit = (a: number, b: number) => (a && b ? Math.min(a, b) : a || b);

function intersect(a: string[] | undefined, b: string[]): string[] {
  return a ? a.filter((x) => b.includes(x)) : b;
}

/** The POLICY documents aimed at this user, merged: lists intersect, restrictions add up (like the client's merge). */
export async function serverPolicyFor(user: Pick<PublicUser, "role">): Promise<ServerPolicy> {
  await ensureDb();
  const d = schema.syncDocument;
  const rows = await getDb()
    .select({ content: d.content, targetRoles: d.targetRoles })
    .from(d)
    .where(and(eq(d.scope, Scope.ORG), eq(d.kind, DocumentKind.POLICY), isNull(d.deletedAt)));
  const out: ServerPolicy = {
    personalProvidersDisabled: false,
    externalSkillSearchDisabled: false,
    personalHostsDisabled: false,
    sandboxRequired: false,
    cloud: { disabled: false, bypassPermissionsAllowed: false, maxSessionsPerUser: 0, maxSessionsPerGroup: 0 },
    maxAttempts: 0, maxParallelAttempts: 0, attemptBudgetUsd: 0, chatAppsDisabled: false, remoteStartsDisabled: false, personalChatBotsDisabled: false };
  for (const r of rows) {
    const roles = Array.isArray(r.targetRoles) ? (r.targetRoles as string[]) : [];
    if (roles.length && !roles.includes(user.role)) continue;
    const m = managedOf(parse({ content: r.content } as DocRow));
    if (m.restrict_providers) out.allowedProviders = intersect(out.allowedProviders, m.allowed_providers);
    if (m.restrict_mcp_servers) out.allowedMcpServers = intersect(out.allowedMcpServers, m.allowed_mcp_servers);
    out.personalProvidersDisabled ||= m.personal_providers_disabled;
    out.externalSkillSearchDisabled ||= m.external_skill_search_disabled;
    out.personalHostsDisabled ||= m.personal_hosts_disabled;
    out.sandboxRequired ||= m.sandbox_required;
    out.chatAppsDisabled ||= m.chat_apps_disabled;
    out.remoteStartsDisabled ||= m.remote_starts_disabled;
    out.personalChatBotsDisabled ||= m.personal_chat_bots_disabled;
    out.maxAttempts = lowest(out.maxAttempts, m.max_attempts);
    out.maxParallelAttempts = lowest(out.maxParallelAttempts, m.max_parallel_attempts);
    out.attemptBudgetUsd = lowest(out.attemptBudgetUsd, m.attempt_budget_usd);
    // Restrictions add up; bypass is opt-in, so one document that allows it is enough unless another turns cloud off.
    out.cloud.disabled ||= m.cloud_disabled;
    out.cloud.bypassPermissionsAllowed ||= m.cloud_bypass_permissions_allowed;
    if (m.cloud_egress_allow.length) out.cloud.egressAllow = intersect(out.cloud.egressAllow, m.cloud_egress_allow);
    out.cloud.maxSessionsPerUser = minLimit(out.cloud.maxSessionsPerUser, m.cloud_max_sessions_per_user);
    out.cloud.maxSessionsPerGroup = minLimit(out.cloud.maxSessionsPerGroup, m.cloud_max_sessions_per_group);
  }
  return out;
}

export function providerAllowed(p: ServerPolicy, provider: { id: string; presetId?: string | null; ownerUserId?: string | null }): boolean {
  if (provider.ownerUserId && p.personalProvidersDisabled) return false;
  if (!p.allowedProviders) return true;
  return p.allowedProviders.includes(provider.id) || (!!provider.presetId && p.allowedProviders.includes(provider.presetId));
}

export function mcpAllowed(p: ServerPolicy, name: string): boolean {
  return !p.allowedMcpServers || p.allowedMcpServers.includes(name);
}
