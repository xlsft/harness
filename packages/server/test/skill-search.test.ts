import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Code } from "@connectrpc/connect";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { deviceLogin, startTestServer, type TestServer } from "./helpers/server.ts";

let ts: TestServer;
let admin: ReturnType<TestServer["as"]>;
let upstream: Server;
const requests: { url: string; auth: string }[] = [];

beforeAll(async () => {
  upstream = createServer((req, res) => {
    requests.push({ url: req.url ?? "", auth: req.headers.authorization ?? "" });
    res.writeHead(503).end();
  });
  await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
  process.env.SKILLS_SH_URL = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
  ts = await startTestServer();
  admin = ts.as((await deviceLogin(ts)).accessToken);
});

afterAll(async () => {
  await ts.close();
  upstream.close();
  delete process.env.SKILLS_SH_URL;
});

beforeEach(() => {
  vi.stubEnv("SKILLS_SH_TOKEN", "test-token");
  requests.length = 0;
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await admin.policy.setManagedPolicy({ policy: {} });
});

const search = () => admin.skills;

describe("skill search", () => {
  it("uses the bundled catalog without a token or remote requests", async () => {
    vi.stubEnv("SKILLS_SH_TOKEN", undefined);
    vi.stubEnv("VERCEL_OIDC_TOKEN", undefined);
    expect(await search().getSkillSearchStatus({})).toMatchObject({ available: true });
    const results = await search().searchSkills({ query: "vercel-labs find-skills", limit: 1 });
    expect(results.skills[0]).toMatchObject({ id: "vercel-labs/skills/find-skills", audits: [] });
    expect((await search().listCuratedSkills({ limit: 3 })).skills).toHaveLength(3);
    await expect(search().getSkillSnapshot({ id: "unknown-repo/never-listed/bogus" })).rejects.toMatchObject({ code: Code.NotFound });
    expect(requests).toEqual([]);
  });

  it("ignores runtime credentials and enforces search limits locally", async () => {
    vi.stubEnv("VERCEL_OIDC_TOKEN", "test-oidc");
    const { skills } = await search().searchSkills({ query: "pdf", limit: 2 });
    expect(skills).toHaveLength(2);
    expect(skills[0]?.url).toBe("https://github.com/" + skills[0]?.source);
    expect((await search().listCuratedSkills({ limit: 300 })).skills).toHaveLength(200);
    await expect(search().searchSkills({ query: " x " })).rejects.toMatchObject({ code: Code.InvalidArgument });
    expect(requests).toEqual([]);
  });

  it("refuses an id that would leave the API's paths", async () => {
    for (const id of ["../../etc/passwd", "a", "a/../b", "a b/c"]) {
      await expect(search().getSkillSnapshot({ id })).rejects.toMatchObject({ code: Code.InvalidArgument });
    }
    expect(requests).toEqual([]);
  });

  it("is stopped by the organization's policy, on the server", async () => {
    await admin.policy.setManagedPolicy({ policy: { externalSkillSearchDisabled: true } });
    expect(await search().getSkillSearchStatus({})).toMatchObject({ available: false, reason: "policy" });
    await expect(search().searchSkills({ query: "pdf" })).rejects.toMatchObject({ code: Code.PermissionDenied });
    expect(requests).toEqual([]);
  });

  it("keeps the skill lists of the policy", async () => {
    const set = await admin.policy.setManagedPolicy({ policy: { restrictSkills: true, allowedSkills: ["deploy", "kit:*"], blockedSkills: ["bad"] } });
    expect(set.policy).toMatchObject({ restrictSkills: true, allowedSkills: ["deploy", "kit:*"], blockedSkills: ["bad"] });
    const off = await admin.policy.setManagedPolicy({ policy: {} });
    expect(off.policy).toMatchObject({ restrictSkills: false, allowedSkills: [], blockedSkills: [] });
  });
});
