import { createContextKey, createContextValues, type ContextValues, type HandlerContext } from "@connectrpc/connect";
import { getAuth } from "../auth/better-auth.ts";
import { config } from "../env.ts";
import { ApiError } from "../lib/errors.ts";
import { enforceIpRateLimit } from "../lib/rate-limit.ts";
import { authenticateAccessToken, toPublicUser, type Principal } from "../services/devices.ts";
import { hostedPrincipal } from "../services/hosted.ts";
import { rolesFresh } from "../services/roles.ts";

/**
 * Internal header carrying the peer address from the HTTP layer into the Connect handlers on the
 * fetch path. Any client-sent value is stripped before the request reaches the router.
 */
export const PEER_IP_HEADER = "x-harness-peer-ip";

/** Client IP address of the current call ("" when unknown). */
export const peerIpKey = createContextKey<string>("", { description: "peer ip" });

/** Filled by requirePrincipal, read by the audit interceptor (rpc/interceptors.ts). */
export const principalHolderKey = createContextKey<{ principal?: Principal }>({}, { description: "principal holder" });

export function contextValuesWithIp(ip: string | undefined): ContextValues {
  return createContextValues().set(peerIpKey, ip ?? "").set(principalHolderKey, {});
}

/** Per-IP token bucket for the unauthenticated DeviceAuthService methods. */
export function rateLimitByIp(ctx: HandlerContext, group: string): void {
  enforceIpRateLimit(group, ctx.values.get(peerIpKey));
}

/**
 * Rejects clients older than HARNESS_MIN_CLIENT_VERSION (User-Agent: harness-client/<version> (...)).
 * Non-harness user agents (browsers, curl, tests) are not checked.
 */
export function checkClientVersion(ctx: HandlerContext): void {
  const min = process.env.HARNESS_MIN_CLIENT_VERSION;
  if (!min) return;
  const ua = ctx.requestHeader.get("user-agent") ?? "";
  const m = /harness-client\/(\d+(?:\.\d+){0,2})/.exec(ua);
  if (!m) return;
  if (compareVersions(m[1]!, min) < 0) {
    throw new ApiError("unsupported_client", `harness-client ${m[1]} is older than the minimum supported ${min}; please update`);
  }
}

export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

// Browser calls are limited to specific account operations. Host registration, publishing,
// tunnels and other device operations still require a bearer token.
const COOKIE_METHODS = new Set([
  "harness.agent.v1.AgentService/GetUserPreferences",
  "harness.agent.v1.AgentService/UpdateUserPreferences",
  "harness.agent.v1.LibraryService/ListAutoMemory",
  "harness.agent.v1.LibraryService/SaveAutoMemoryFile",
  "harness.agent.v1.LibraryService/DeleteAutoMemoryFile",
  "harness.library.v1.TrackerConnectionService/SearchConnectionIssues",
  "harness.library.v1.TrackerConnectionService/ListConnectionFields",
  "harness.library.v1.BoardService/ListBoards",
  "harness.library.v1.BoardService/GetBoard",
  "harness.library.v1.BoardService/CreateBoard",
  "harness.library.v1.BoardService/UpdateBoard",
  "harness.library.v1.BoardService/DeleteBoard",
  "harness.library.v1.BoardService/ListCards",
  "harness.library.v1.BoardService/GetCard",
  "harness.library.v1.BoardService/CreateCard",
  "harness.library.v1.BoardService/UpdateCard",
  "harness.library.v1.BoardService/MoveCard",
  "harness.library.v1.BoardService/DeleteCard",
  "harness.library.v1.BoardService/RetryCardOutput",
  "harness.library.v1.BoardService/LinkCard",
  "harness.library.v1.BoardService/RelateCard",
  "harness.library.v1.BoardService/CommentCard",
  "harness.library.v1.BoardService/DeleteCardComment",
  "harness.library.v1.BoardService/SyncBoard",
  "harness.library.v1.BoardService/ListSavedViews",
  "harness.library.v1.BoardService/SaveView",
  "harness.library.v1.BoardService/DeleteSavedView",
  "harness.library.v1.ProjectService/ListProjects",
  "harness.library.v1.ProjectService/GetProject",
  "harness.library.v1.ProjectService/CreateProject",
  "harness.library.v1.ProjectService/UpdateProject",
  "harness.library.v1.ProjectService/DeleteProject",
  "harness.library.v1.ProjectService/SetProjectShares",
  "harness.library.v1.ProjectService/EnsureDefaultProject",
  "harness.library.v1.ProjectService/ListProviderProjects",
  "harness.library.v1.ProjectService/ListProjectMembers",
  "harness.library.v1.KnowledgeService/ListKnowledgeDocuments",
  "harness.library.v1.KnowledgeService/GetKnowledgeDocument",
  "harness.library.v1.KnowledgeService/CreateKnowledgeDocument",
  "harness.library.v1.KnowledgeService/UpdateKnowledgeDocument",
  "harness.library.v1.KnowledgeService/DeleteKnowledgeDocument",
  "harness.library.v1.KnowledgeService/SearchKnowledge",
  "harness.library.v1.KnowledgeService/ListKnowledgeSources",
  "harness.library.v1.KnowledgeService/BrowseKnowledgeSource",
  "harness.relay.v1.InboxService/ListInbox",
  "harness.relay.v1.InboxService/WatchInbox",
  "harness.relay.v1.InboxService/MarkInboxRead",
  "harness.library.v1.ArtifactService/GetArtifact",
  "harness.library.v1.ArtifactService/OpenArtifact",
  "harness.library.v1.ArtifactService/UpdateArtifact",
  "harness.library.v1.ArtifactService/DeleteArtifact",
  "harness.library.v1.TrackerConnectionService/ListTrackerConnections",
  "harness.library.v1.TrackerConnectionService/PutTrackerConnection",
  "harness.library.v1.TrackerConnectionService/DeleteTrackerConnection",
  "harness.library.v1.TrackerConnectionService/TestTrackerConnection",
  "harness.library.v1.TrackerConnectionService/StartTrackerOAuth",
  "harness.library.v1.KnowledgeConnectionService/ListKnowledgeConnections",
  "harness.library.v1.KnowledgeConnectionService/PutKnowledgeConnection",
  "harness.library.v1.KnowledgeConnectionService/DeleteKnowledgeConnection",
  "harness.library.v1.KnowledgeConnectionService/TestKnowledgeConnection",
  "harness.library.v1.KnowledgeConnectionService/StartKnowledgeOAuth",
  "harness.vcs.v1.VcsService/ListUserConnections",
  "harness.vcs.v1.VcsService/StartUserAuth",
  "harness.vcs.v1.VcsService/GetUserAuthStatus",
  "harness.vcs.v1.VcsService/RevokeUserAuth",
  "harness.vcs.v1.VcsService/ListConnections",
  "harness.vcs.v1.VcsService/GetGitHubAppManifest",
  "harness.vcs.v1.VcsService/PutConnection",
  "harness.vcs.v1.VcsService/DeleteConnection",
  "harness.speech.v1.SpeechService/ListProviders",
  "harness.speech.v1.SpeechService/ListVoices",
  "harness.speech.v1.SpeechService/Transcribe",
  "harness.speech.v1.SpeechService/Synthesize",
  "harness.speech.v1.SpeechService/SetProviderKey",
  "harness.speech.v1.SpeechService/ClearProviderKey",
  "harness.mcp.v1.McpService/ListServers",
  "harness.mcp.v1.McpService/CreateServer",
  "harness.mcp.v1.McpService/UpdateServer",
  "harness.sync.v1.SyncService/PutDocument",
  "harness.sync.v1.SyncService/DeleteDocument",
  "harness.library.v1.ArtifactService/ListArtifacts",
  "harness.sync.v1.SyncService/ListChanges",
  "harness.sync.v1.SyncService/ListSessions",
  "harness.sync.v1.SyncService/DeleteSession",
  "harness.sync.v1.SyncService/GetSessionTranscript",
  "harness.sync.v1.SyncService/UpsertSession",
  "harness.sync.v1.SyncService/AppendSessionEvents",
  "harness.llm.v1.GatewayService/ListModels",
  "harness.llm.v1.GatewayService/StreamMessage",
  "harness.relay.v1.RelayService/ListHosts",
  "harness.relay.v1.RelayService/SubscribeSession",
  "harness.relay.v1.RelayService/SendUserMessage",
  "harness.relay.v1.RelayService/Interrupt",
  "harness.relay.v1.RelayService/RespondToPermission",
  "harness.relay.v1.RelayService/AnswerQuestion",
  "harness.relay.v1.RelayService/RespondToPlan",
]);

const COOKIE_SERVICES = new Set([
  "harness.apps.v1.ChatAppService",
  "harness.auth.v1.AdminService",
  "harness.auth.v1.AuditService",
  "harness.auth.v1.DecisionLogService",
  "harness.auth.v1.BillingService",
  "harness.auth.v1.DirectoryService",
  "harness.auth.v1.RoleService",
  "harness.cloud.v1.CloudService",
  "harness.auth.v1.MfaService",
  "harness.auth.v1.PolicyService",
  "harness.auth.v1.SsoService",
  "harness.auth.v1.DeviceAuthService",
  "harness.llm.v1.ProviderService",
  "harness.llm.v1.ProviderLimitsService",
  "harness.llm.v1.UsageService",
]);

/** The signed-in browser, for an allowed same-origin call. */
async function principalFromCookie(ctx: HandlerContext): Promise<Principal | undefined> {
  if (!ctx.requestHeader.get("cookie")) return undefined;
  if (!COOKIE_SERVICES.has(ctx.service.typeName) && !COOKIE_METHODS.has(`${ctx.service.typeName}/${ctx.method.name}`)) return undefined;
  // A cookie is sent by the browser whatever page asked: only our own pages count. The Origin header cannot be forged by one.
  const origin = ctx.requestHeader.get("origin");
  if (!origin || origin !== new URL(config().publicUrl).origin) return undefined;
  const s = await getAuth().api.getSession({ headers: ctx.requestHeader });
  if (!s?.user || (s.user as { banned?: boolean }).banned || (s.session as { mfaPending?: boolean }).mfaPending) return undefined;
  return { user: toPublicUser(s.user as { id: string; email: string; name: string; role: string | null }), via: "session" };
}

// Only interactive turns may upload and publish artifacts. Scheduled tokens never have these methods.
const CHAT_METHODS = new Set([
  "harness.mcp.v1.McpService/GetServer",
  "harness.mcp.v1.McpService/ListTools",
  "harness.mcp.v1.McpService/CallTool",
  "harness.objects.v1.ObjectsService/StartUpload",
  "harness.objects.v1.ObjectsService/UploadChunk",
  "harness.objects.v1.ObjectsService/FinishUpload",
  "harness.library.v1.ArtifactService/PublishArtifact",
]);
const HOSTED_METHODS = new Set([
  "harness.llm.v1.GatewayService/StreamMessage",
  "harness.llm.v1.GatewayService/CountTokens",
  "harness.prompts.v1.PromptService/GetBundle",
  "harness.search.v1.SearchService/Search",
  "harness.library.v1.ArtifactService/ListArtifacts",
  "harness.library.v1.KnowledgeService/ListKnowledgeDocuments",
  "harness.library.v1.KnowledgeService/GetKnowledgeDocument",
  "harness.library.v1.KnowledgeService/SearchKnowledge",
  "harness.library.v1.KnowledgeService/ListKnowledgeSources",
  "harness.library.v1.ProjectService/ListProjects",
  "harness.library.v1.BoardService/ListBoards",
  "harness.library.v1.BoardService/GetBoard",
  "harness.library.v1.BoardService/ListCards",
  "harness.library.v1.BoardService/GetCard",
]);

/** Authenticates `Authorization: Bearer hat_…`, or the session cookie of the web console. */
export async function requirePrincipal(ctx: HandlerContext): Promise<Principal> {
  checkClientVersion(ctx);
  await rolesFresh();
  const authz = ctx.requestHeader.get("authorization");
  const m = authz ? /^Bearer\s+(\S+)$/i.exec(authz.trim()) : null;
  const method = ctx.service.typeName + "/" + ctx.method.name;
  const p = m?.[1]?.startsWith("turn_")
    ? (HOSTED_METHODS.has(method) || CHAT_METHODS.has(method)) && hostedPrincipal(m[1], CHAT_METHODS.has(method))
    : m ? await authenticateAccessToken(m[1]!) : authz ? undefined : await principalFromCookie(ctx);
  if (!p) throw new ApiError("authentication", "Missing or invalid access token");
  ctx.values.get(principalHolderKey).principal = p;
  return p;
}
