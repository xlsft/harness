import { tmpdir } from "node:os";
import { afterAll, expect, it, vi } from "vitest";
import { closeDb, ensureDb, getDb, schema } from "../src/db/index.ts";
import { resetConfig } from "../src/env.ts";
import { createBoard, createCard, getCard, listCards, relateCard } from "../src/services/boards.ts";
import type { Principal } from "../src/services/devices.ts";
import * as projects from "../src/services/projects.ts";

afterAll(async () => {
  vi.restoreAllMocks();
  await closeDb();
  vi.unstubAllEnvs();
  resetConfig();
});

it("skips redundant access reads for unrelated cards and filters linked personal cards", async () => {
  vi.stubEnv("DATABASE_URL", "memory://");
  vi.stubEnv("HARNESS_DATA_DIR", tmpdir());
  vi.stubEnv("HARNESS_SECRET", "board-relations-secret-for-testing");
  resetConfig();
  await ensureDb();
  const owner: Principal = { via: "session", user: { id: "owner", name: "Owner", email: "owner@example.test", role: "user" } };
  const reader: Principal = { via: "session", user: { id: "reader", name: "Reader", email: "reader@example.test", role: "user" } };
  const now = new Date();
  await getDb().insert(schema.user).values([owner, reader].map(({ user }) => ({ ...user, createdAt: now, updatedAt: now })));
  const { row: project } = await projects.createProject(owner, {
    scope: "personal",
    metadata: { name: "App", ticker: "APP" },
    shares: [{ subject: "everyone", subjectId: "", level: "view" }],
  });
  const shared = await createBoard(owner, { projectId: project.id, scope: "shared", name: "Team" });
  const personal = await createBoard(owner, { projectId: project.id, scope: "personal", name: "Mine" });
  const task = await createCard(owner, { boardId: shared.row.id, title: "Task" });
  const blocker = await createCard(owner, { boardId: personal.row.id, title: "Blocker" });

  const access = vi.spyOn(projects, "levels");
  expect(await listCards(reader, {})).toMatchObject([{ key: task.key, relations: [] }]);
  expect(access).toHaveBeenCalledTimes(1);

  await relateCard(owner, blocker.row.id, { kind: "blocks", other: task.row.id });
  expect((await getCard(owner, task.row.id)).relations).toMatchObject([{ kind: "blocked_by", cardId: blocker.row.id }]);
  expect((await getCard(reader, task.row.id)).relations).toEqual([]);
});
