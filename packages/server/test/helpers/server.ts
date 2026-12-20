/**
 * In-process test server: the same route table as Nitro (src/http/routes.ts) mounted on an
 * H3 app and served on an ephemeral port, plus Connect clients for the RPC services.
 */
import { ChatAppService } from "../../src/gen/harness/apps/v1/apps_pb.ts";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createClient, type Client } from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-node";
import { H3, serve } from "h3";
import { AdminService } from "../../src/gen/harness/auth/v1/admin_pb.ts";
import { AuditService } from "../../src/gen/harness/auth/v1/audit_pb.ts";
import { DecisionLogService } from "../../src/gen/harness/auth/v1/decision_log_pb.ts";
import { BillingService } from "../../src/gen/harness/auth/v1/billing_pb.ts";
import { DirectoryService } from "../../src/gen/harness/auth/v1/directory_pb.ts";
import { RoleService } from "../../src/gen/harness/auth/v1/roles_pb.ts";
import { MfaService } from "../../src/gen/harness/auth/v1/mfa_pb.ts";
import { PolicyService } from "../../src/gen/harness/auth/v1/managed_policy_pb.ts";
import { SkillSearchService } from "../../src/gen/harness/skills/v1/search_pb.ts";
import { SsoService } from "../../src/gen/harness/auth/v1/sso_pb.ts";
import { DeviceAuthService, PollDeviceAuthResponse_Status } from "../../src/gen/harness/auth/v1/auth_pb.ts";
import { GatewayService } from "../../src/gen/harness/llm/v1/gateway_pb.ts";
import { ProviderService } from "../../src/gen/harness/llm/v1/providers_pb.ts";
import { McpService } from "../../src/gen/harness/mcp/v1/mcp_pb.ts";
import { PromptService } from "../../src/gen/harness/prompts/v1/prompts_pb.ts";
import { HostAgentService, HostsService } from "../../src/gen/harness/relay/v1/hosts_pb.ts";
import { RelayService } from "../../src/gen/harness/relay/v1/relay_pb.ts";
import { InboxService } from "../../src/gen/harness/relay/v1/inbox_pb.ts";
import { SyncService } from "../../src/gen/harness/sync/v1/sync_pb.ts";
import { UsageService } from "../../src/gen/harness/llm/v1/usage_pb.ts";
import { VcsService } from "../../src/gen/harness/vcs/v1/vcs_pb.ts";
import { ArtifactService } from "../../src/gen/harness/library/v1/artifacts_pb.ts";
import { KnowledgeService } from "../../src/gen/harness/library/v1/knowledge_pb.ts";
import { BoardService } from "../../src/gen/harness/library/v1/boards_pb.ts";
import { ProjectService } from "../../src/gen/harness/library/v1/projects_pb.ts";
import { TrackerConnectionService } from "../../src/gen/harness/library/v1/tracker_connections_pb.ts";
import { KnowledgeConnectionService } from "../../src/gen/harness/library/v1/knowledge_connections_pb.ts";
import { TranscriptSearchService } from "../../src/gen/harness/library/v1/transcripts_pb.ts";
import { ObjectsService } from "../../src/gen/harness/objects/v1/objects_pb.ts";
import { createTempDatabase, type TempDatabase } from "./pg.ts";

const ROOT = resolve(import.meta.dirname, "../..");

export const ADMIN = { email: "admin@test.local", password: "admin-password-1" };

export interface TestServer {
  url: string;
  auth: Client<typeof DeviceAuthService>;
  admin: Client<typeof AdminService>;
  gateway: Client<typeof GatewayService>;
  apps: Client<typeof ChatAppService>;
  providers: Client<typeof ProviderService>;
  usage: Client<typeof UsageService>;
  prompts: Client<typeof PromptService>;
  sync: Client<typeof SyncService>;
  mcp: Client<typeof McpService>;
  relay: Client<typeof RelayService>;
  hosts: Client<typeof HostsService>;
  hostAgent: Client<typeof HostAgentService>;
  inbox: Client<typeof InboxService>;
  vcs: Client<typeof VcsService>;
  artifacts: Client<typeof ArtifactService>;
  knowledge: Client<typeof KnowledgeService>;
  boards: Client<typeof BoardService>;
  trackers: Client<typeof TrackerConnectionService>;
  knowledgeSources: Client<typeof KnowledgeConnectionService>;
  projects: Client<typeof ProjectService>;
  transcripts: Client<typeof TranscriptSearchService>;
  objects: Client<typeof ObjectsService>;
  audit: Client<typeof AuditService>;
  decisionLog: Client<typeof DecisionLogService>;
  billing: Client<typeof BillingService>;
  directory: Client<typeof DirectoryService>;
  mfa: Client<typeof MfaService>;
  policy: Client<typeof PolicyService>;
  sso: Client<typeof SsoService>;
  roles: Client<typeof RoleService>;
  /** Connect clients authenticated with the given access token. */
  as(token: string): {
    auth: Client<typeof DeviceAuthService>;
    admin: Client<typeof AdminService>;
    gateway: Client<typeof GatewayService>;
    apps: Client<typeof ChatAppService>;
    providers: Client<typeof ProviderService>;
    usage: Client<typeof UsageService>;
    prompts: Client<typeof PromptService>;
    sync: Client<typeof SyncService>;
    mcp: Client<typeof McpService>;
    skills: Client<typeof SkillSearchService>;
    relay: Client<typeof RelayService>;
    hosts: Client<typeof HostsService>;
    hostAgent: Client<typeof HostAgentService>;
    inbox: Client<typeof InboxService>;
    vcs: Client<typeof VcsService>;
    artifacts: Client<typeof ArtifactService>;
    knowledge: Client<typeof KnowledgeService>;
    boards: Client<typeof BoardService>;
  trackers: Client<typeof TrackerConnectionService>;
  knowledgeSources: Client<typeof KnowledgeConnectionService>;
  projects: Client<typeof ProjectService>;
    transcripts: Client<typeof TranscriptSearchService>;
    objects: Client<typeof ObjectsService>;
    audit: Client<typeof AuditService>;
    decisionLog: Client<typeof DecisionLogService>;
    billing: Client<typeof BillingService>;
    directory: Client<typeof DirectoryService>;
    mfa: Client<typeof MfaService>;
    policy: Client<typeof PolicyService>;
    sso: Client<typeof SsoService>;
    roles: Client<typeof RoleService>;
  };
  close(): Promise<void>;
}

export async function startTestServer(env: Record<string, string> = {}): Promise<TestServer> {
  process.env.HARNESS_DATA_DIR = mkdtempSync(join(tmpdir(), "harness-test-"));
  // In-memory PGlite unless the caller passes DATABASE_URL (test/postgres.test.ts); never a shell DATABASE_URL.
  // TEST_ALL_ON_POSTGRES=1 with TEST_DATABASE_URL runs every suite on a throwaway database on that server.
  process.env.DATABASE_URL = "memory://";
  let tempDb: TempDatabase | undefined;
  if (!env.DATABASE_URL && process.env.TEST_ALL_ON_POSTGRES === "1" && process.env.TEST_DATABASE_URL) {
    tempDb = await createTempDatabase(process.env.TEST_DATABASE_URL);
    process.env.DATABASE_URL = tempDb.url;
  }
  process.env.HARNESS_SECRET = "test-secret-test-secret-test-secret-0123456789";
  process.env.HARNESS_ADMIN_EMAIL = ADMIN.email;
  process.env.HARNESS_ADMIN_PASSWORD = ADMIN.password;
  process.env.HARNESS_UPSTREAM_RETRY_BASE_MS = "5";
  process.env.HARNESS_PROMPTS_DIR = join(ROOT, "prompts");
  // device-flow endpoints are rate limited per IP; every test client is 127.0.0.1
  process.env.HARNESS_DEVICE_RATE_LIMIT_PER_MIN = "10000";
  // Never the network: a test of the price catalog turns it on, with the URL of a local mock.
  process.env.HARNESS_MODEL_PRICES = "off";
  Object.assign(process.env, env);

  const { routes } = await import("../../src/http/routes.ts");
  const app = new H3();
  for (const r of routes) {
    const mod = await import(resolve(ROOT, r.handler));
    app.on(r.method ?? "", r.route, mod.default);
  }
  const server = serve(app, { port: 0, hostname: "127.0.0.1", silent: true });
  await server.ready();
  const url = server.url!.replace(/\/$/, "");
  process.env.HARNESS_PUBLIC_URL = url;

  const { bootstrap } = await import("../../src/bootstrap.ts");
  await bootstrap();

  const clients = (token?: string) => {
    const transport = createConnectTransport({
      baseUrl: url,
      httpVersion: "1.1",
      interceptors: token
        ? [
            (next) => async (req) => {
              req.header.set("authorization", `Bearer ${token}`);
              return next(req);
            },
          ]
        : [],
    });
    return {
      auth: createClient(DeviceAuthService, transport),
      admin: createClient(AdminService, transport),
      gateway: createClient(GatewayService, transport),
      apps: createClient(ChatAppService, transport),
      providers: createClient(ProviderService, transport),
      usage: createClient(UsageService, transport),
      prompts: createClient(PromptService, transport),
      sync: createClient(SyncService, transport),
      mcp: createClient(McpService, transport),
      skills: createClient(SkillSearchService, transport),
      relay: createClient(RelayService, transport),
      hosts: createClient(HostsService, transport),
      hostAgent: createClient(HostAgentService, transport),
      inbox: createClient(InboxService, transport),
      vcs: createClient(VcsService, transport),
      artifacts: createClient(ArtifactService, transport),
      knowledge: createClient(KnowledgeService, transport),
      boards: createClient(BoardService, transport),
      trackers: createClient(TrackerConnectionService, transport),
      knowledgeSources: createClient(KnowledgeConnectionService, transport),
      projects: createClient(ProjectService, transport),
      transcripts: createClient(TranscriptSearchService, transport),
      objects: createClient(ObjectsService, transport),
      audit: createClient(AuditService, transport),
      decisionLog: createClient(DecisionLogService, transport),
      billing: createClient(BillingService, transport),
      directory: createClient(DirectoryService, transport),
      mfa: createClient(MfaService, transport),
      policy: createClient(PolicyService, transport),
      sso: createClient(SsoService, transport),
      roles: createClient(RoleService, transport),
    };
  };

  return {
    url,
    ...clients(),
    as: (token) => clients(token),
    close: async () => {
      const { closeAllConnections } = await import("../../src/mcp/proxy.ts");
      await closeAllConnections();
      await server.close(true);
      const { closeDb } = await import("../../src/db/index.ts");
      const { resetAuth } = await import("../../src/auth/better-auth.ts");
      await closeDb();
      resetAuth();
      await tempDb?.drop();
    },
  };
}

/** Signs in through Better Auth and returns the session cookie header. */
export async function signIn(url: string, email: string, password: string): Promise<string> {
  const res = await fetch(`${url}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: url },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(`sign-in failed: ${res.status} ${await res.text()}`);
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}

/** Approves (or denies) a user code on the /device page as the signed-in user. */
export async function decideOnDevicePage(url: string, cookie: string, userCode: string, action: "approve" | "deny") {
  return fetch(`${url}/device`, {
    method: "POST",
    headers: { cookie, origin: url, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code: userCode, action }).toString(),
  });
}

/** Full device flow for a user; returns the credentials. */
export async function deviceLogin(ts: TestServer, email = ADMIN.email, password = ADMIN.password) {
  const cookie = await signIn(ts.url, email, password);
  const start = await ts.auth.startDeviceAuth({ clientName: "harness-client", deviceName: "test-box", os: "linux", arch: "amd64" });
  const res = await decideOnDevicePage(ts.url, cookie, start.userCode, "approve");
  if (!res.ok) throw new Error(`approve failed: ${res.status}`);
  const poll = await ts.auth.pollDeviceAuth({ deviceCode: start.deviceCode });
  if (poll.status !== PollDeviceAuthResponse_Status.APPROVED || !poll.credentials) throw new Error(`poll status ${poll.status}`);
  return { ...poll.credentials, cookie };
}

/** Creates a user through the Better Auth admin plugin (admin session cookie) and logs a device in. */
export async function createUserAndLogin(ts: TestServer, adminCookie: string, email: string, password = "user-password-1", role = "user") {
  const res = await fetch(`${ts.url}/api/auth/admin/create-user`, {
    method: "POST",
    headers: { cookie: adminCookie, origin: ts.url, "content-type": "application/json" },
    body: JSON.stringify({ email, password, name: email.split("@")[0], role }),
  });
  if (!res.ok) throw new Error(`create-user failed: ${res.status} ${await res.text()}`);
  return deviceLogin(ts, email, password);
}

/** JSON call to the admin HTTP API with a bearer token. */
export async function adminApi(url: string, token: string, method: string, path: string, body?: unknown) {
  const res = await fetch(`${url}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}
