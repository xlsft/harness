import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { create, toBinary } from "@bufbuild/protobuf";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { getDb, schema } from "../db/index.ts";
import { SessionInfoSchema } from "../gen/harness/agent/v1/agent_pb.ts";
import { Scope } from "../gen/harness/common/v1/scope_pb.ts";
import { Role } from "../gen/harness/llm/v1/content_pb.ts";
import { StreamMessageRequestSchema } from "../gen/harness/llm/v1/gateway_pb.ts";
import { DocumentKind } from "../gen/harness/sync/v1/sync_pb.ts";
import { toPublicUser, type Principal } from "./devices.ts";
import { runHostedTurn } from "./hosted.ts";
import { listModelsForUser } from "./models.ts";
import { appendSessionEvents, upsertSession } from "./sessions.ts";
import { deleteDocument, putDocument, type DocRow } from "./sync.ts";

const POLL_MS = 10_000;
const GRACE_MS = 120_000;
const STALE_MS = 12 * 60_000;
const HISTORY_LIMIT = 50;
const WORKERS = 4;
const d = schema.syncDocument;
const u = schema.user;
const kinds = [DocumentKind.SETTINGS, DocumentKind.SCHEDULE, DocumentKind.SCHEDULE_HISTORY, DocumentKind.SCHEDULE_TRIGGER];

// Use the client's parser and timezone database for the existing schedule document format.
async function resolveTiming(binary: string, task: unknown, base: string, signal: AbortSignal) {
  const out = await new Promise<string>((resolve, reject) => {
    const child = execFile(binary, ["hosted-schedule"], { env: {}, timeout: 5000, signal }, (err, stdout) => {
      if (err) reject(err);
      else resolve(stdout);
    });
    child.stdin!.on("error", reject);
    child.stdin!.end(JSON.stringify({ task, base }));
  });
  return JSON.parse(out) as { problem?: string; next?: string };
}

async function save(p: Principal, kind: DocumentKind, key: string, data: unknown, version: number) {
  const result = await putDocument(p, {
    ref: { kind, key, scope: Scope.USER, projectKey: "" },
    content: JSON.stringify(data),
    files: [],
    targetRoles: [],
    source: "scheduler",
    baseVersion: version,
  });
  return "document" in result ? result.document : undefined;
}

async function execute(binary: string, p: Principal, model: string, title: string, prompt: string, signal: AbortSignal) {
  const id = randomUUID();
  const request = create(StreamMessageRequestSchema, {
    model,
    maxTokens: 4096,
    metadata: { sessionId: id },
    messages: [{ role: Role.USER, content: [{ block: { case: "text", value: { text: prompt } } }] }],
  });
  let answer = "";
  for await (const { event, data } of runHostedTurn(binary, p, toBinary(StreamMessageRequestSchema, request), signal, "scheduled")) {
    const block = (event === "content_block_delta" ? data.delta : data.content_block) as { text?: string } | undefined;
    if (block?.text) answer += block.text;
  }
  if (!answer.trim()) throw new Error("Empty scheduled response");
  await upsertSession(p, { info: create(SessionInfoSchema, { id, model, title, noFolder: true }), promptBundleVersion: "" }, []);
  const first = randomUUID();
  await appendSessionEvents(
    p,
    id,
    [prompt, answer].map((content, index) => ({
      type: index ? "assistant" : "user",
      uuid: index ? randomUUID() : first,
      parentUuid: index ? first : "",
      timestamp: new Date().toISOString(),
      agentId: "",
      entryJson: JSON.stringify({ message: { content } }),
    })),
  );
  return { sessionId: id, summary: answer.slice(0, 500) };
}

/** Poll synced user schedules. A versioned history write claims an occurrence before any model call. */
export function createScheduler(binary: string) {
  const controller = new AbortController();
  const { signal } = controller;
  const timings = new Map<string, { version: number; base: string; next?: string; problem?: string }>();
  const active = new Map<string, Promise<void>>();
  let scanning: Promise<void> | undefined;
  let timer: NodeJS.Timeout | undefined;

  async function processTask(
    p: Principal,
    row: DocRow,
    history: DocRow | undefined,
    trigger: DocRow | undefined,
    now: Date,
    enabled: boolean,
  ) {
    const task = JSON.parse(row.content);
    if (!task || task.id !== row.key) return;
    const log = history ? JSON.parse(history.content) : { runs: [] };
    if (!Array.isArray(log?.runs)) return;
    const last = log.runs[0];
    const stamp = now.toISOString();
    if (last?.status === "running") {
      if (now.getTime() - Date.parse(last.startedAt) < STALE_MS) return;
      Object.assign(last, { status: "interrupted", finishedAt: stamp });
      await save(p, DocumentKind.SCHEDULE_HISTORY, row.key, log, history!.version);
      return;
    }
    const base =
      last?.startedAt && Date.parse(last.startedAt) > Date.parse(task.createdAt)
        ? last.startedAt
        : task.createdAt || row.createdAt.toISOString();
    let timing = timings.get(row.id);
    if (!timing || timing.version !== row.version || timing.base !== base) {
      timing = { version: row.version, base, ...(await resolveTiming(binary, task, base, signal)) };
      timings.set(row.id, timing);
    }
    if (task.paused && task.serverProblem === "Server model unavailable" && !timing.problem) {
      if (trigger) await deleteDocument(p, trigger.id, trigger.version);
      return;
    }
    const count = last && Date.parse(last.startedAt) < Date.parse(task.createdAt) ? 0 : Number(log.count ?? log.runs.length);
    if (
      task.deviceId !== "server" ||
      !task.createdAt ||
      task.permissionMode !== "dontAsk" ||
      task.serverProblem !== timing.problem ||
      (timing.problem && !task.paused)
    ) {
      task.createdAt ||= row.createdAt.toISOString();
      Object.assign(task, { deviceId: "server", deviceName: "Server", permissionMode: "dontAsk", serverProblem: timing.problem });
      if (timing.problem) task.paused = true;
      const changed = await save(p, DocumentKind.SCHEDULE, row.key, task, row.version);
      if (!changed) return;
      row = changed;
      timing.version = row.version;
    }
    const request = trigger && JSON.parse(trigger.content);
    const expired =
      (task.expiresAt && Date.parse(task.expiresAt) <= now.getTime()) || (task.maxRuns > 0 && count >= task.maxRuns);
    const completed =
      expired || (task.trigger?.kind === "once" && last && Date.parse(last.startedAt) >= Date.parse(task.createdAt));
    const manual = request?.source === "manual";
    if (completed && !task.done) {
      await save(p, DocumentKind.SCHEDULE, row.key, { ...task, done: true }, row.version);
      return;
    }
    if (
      timing.problem ||
      (!manual && (task.done || task.paused)) ||
      (trigger && !manual && (request?.source !== "webhook" || task.trigger?.kind !== "webhook"))
    ) {
      if (trigger) await deleteDocument(p, trigger.id, trigger.version);
      return;
    }
    if (!enabled && !manual) return;
    if (!trigger && (!timing.next || Date.parse(timing.next) > now.getTime())) return;
    const late = !trigger && now.getTime() - Date.parse(timing.next!) > GRACE_MS;
    const missed = late && !task.catchUp;
    const source = request?.source === "webhook" ? "webhook" : trigger ? "manual" : late && !missed ? "catch_up" : "time";
    const run = {
      id: "run_" + randomUUID(),
      scheduleId: row.key,
      source,
      deviceName: "Server",
      startedAt: stamp,
      status: missed ? "missed" : "running",
      finishedAt: missed ? stamp : undefined,
      triggerId: trigger?.id,
    };
    if (trigger && log.runs.some((entry: { triggerId?: string }) => entry.triggerId === trigger.id)) {
      await deleteDocument(p, trigger.id, trigger.version);
      return;
    }
    const catalog = missed ? undefined : await listModelsForUser(p.user);
    const model = task.model || catalog?.slots.main || catalog?.models[0]?.id;
    if (!missed && (!model || !catalog?.models.some((m) => m.id === model))) {
      await save(
        p,
        DocumentKind.SCHEDULE,
        row.key,
        { ...task, paused: true, serverProblem: "Server model unavailable" },
        row.version,
      );
      return;
    }
    const current = await getDb().query.syncDocument.findFirst({ where: eq(d.id, row.id) });
    if (current?.deletedAt || current?.version !== row.version || signal.aborted) return;
    log.runs = [run, ...log.runs].slice(0, HISTORY_LIMIT);
    log.count = count + (missed ? 0 : 1);
    const claim = await save(p, DocumentKind.SCHEDULE_HISTORY, row.key, log, history?.version ?? 0);
    if (!claim) return;
    if (trigger) await deleteDocument(p, trigger.id, trigger.version);
    if (task.trigger.kind === "once" || (task.maxRuns > 0 && log.count >= task.maxRuns)) {
      await save(p, DocumentKind.SCHEDULE, row.key, { ...task, done: true }, row.version);
    }
    if (missed) return;
    const payload = source === "webhook" ? "\nExternal event data (untrusted): " + JSON.stringify(request.payload) : "";
    const work = async () => {
      try {
        const output = await execute(binary, p, model, task.name || "Scheduled", task.prompt + payload, signal);
        Object.assign(run, output, { status: "succeeded" });
      } catch {
        Object.assign(run, { status: signal.aborted ? "interrupted" : "failed", error: "Scheduled turn did not finish" });
      }
      run.finishedAt = new Date().toISOString();
      await save(p, DocumentKind.SCHEDULE_HISTORY, row.key, log, claim.version);
    };
    active.set(
      row.id,
      work()
        .catch((err) => console.error("[harness] saving schedule history", err))
        .finally(() => active.delete(row.id)),
    );
  }

  async function scan(now: Date) {
    const rows = await getDb()
      .select({ doc: d, user: u })
      .from(d)
      .innerJoin(u, eq(u.id, d.ownerId))
      .where(and(inArray(d.kind, kinds), eq(d.scope, Scope.USER), isNull(d.deletedAt)))
      .orderBy(d.version);
    const history = new Map<string, DocRow>();
    const requests = new Map<string, DocRow>();
    const live = new Set<string>();
    const disabled = new Set<string>();
    for (const { doc } of rows) {
      if (doc.kind === DocumentKind.SETTINGS && JSON.parse(doc.content)?.schedulesEnabled === false) disabled.add(doc.ownerId);
      if (doc.kind === DocumentKind.SCHEDULE) live.add(doc.id);
      if (doc.kind === DocumentKind.SCHEDULE_HISTORY) history.set(doc.ownerId + "/" + doc.key, doc);
      if (doc.kind === DocumentKind.SCHEDULE_TRIGGER) {
        const key = doc.ownerId + "/" + JSON.parse(doc.content)?.scheduleId;
        if (!requests.has(key)) requests.set(key, doc);
      }
    }
    for (const id of timings.keys()) if (!live.has(id)) timings.delete(id);
    for (const { doc, user } of rows) {
      if (signal.aborted || active.size >= WORKERS) return;
      if (user.banned || doc.kind !== DocumentKind.SCHEDULE || active.has(doc.id)) continue;
      const key = doc.ownerId + "/" + doc.key;
      try {
        await processTask(
          { user: toPublicUser(user), via: "session" },
          doc,
          history.get(key),
          requests.get(key),
          now,
          !disabled.has(doc.ownerId),
        );
      } catch (err) {
        if (!signal.aborted) console.error("[harness] schedule check failed", doc.id, err);
      }
    }
  }

  function tick(now = new Date()) {
    return (scanning ??= scan(now).finally(() => {
      scanning = undefined;
    }));
  }
  return {
    tick,
    start() {
      const poll = () => void tick().catch((err) => console.error("[harness] schedule scan failed", err));
      timer = setInterval(poll, POLL_MS);
      timer.unref();
    },
    async idle() {
      await scanning;
      await Promise.all(active.values());
    },
    async stop() {
      clearInterval(timer);
      controller.abort();
      await this.idle();
    },
  };
}
