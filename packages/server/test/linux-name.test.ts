import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { openDb, schema } from "../src/db/index.ts";
import { runMigrations } from "../src/db/migrate.ts";
import { migrations } from "../src/db/migrations.generated.ts";

it("backfills Linux logins, keeps each suffix stable and never reassigns a deleted identity", async () => {
  const store = openDb({ driver: "pglite", dataDir: "memory://" });
  const { user } = schema;
  const { db } = store;
  try {
    await runMigrations(store.inTransaction, migrations.filter(m => m.id < "0036_cloud_machines"));
    await store.inTransaction(async q => {
      await q(`INSERT INTO "user" (id, name, username, email, email_verified, created_at, updated_at)
        VALUES ('a', 'Alice', 'Root', 'a@example.org', true, now(), now()),
               ('b', 'Bob', NULL, 'root@example.net', true, now(), now())`);
    });
    await runMigrations(store.inTransaction);
    const [alice, bob] = await db.select().from(user).orderBy(user.id);
    if (!alice || !bob) throw new Error("Missing migrated accounts");
    expect(alice.safeLinuxName).toMatch(/^root_h\d+$/);
    expect(bob.safeLinuxName).toMatch(/^root_h\d+$/);
    expect(alice.safeLinuxName).not.toBe(bob.safeLinuxName);
    const suffix = alice.safeLinuxName.slice("root".length);
    const [changed] = await db.update(user).set({ username: "9.Test", safeLinuxName: "root" }).where(eq(user.id, "a")).returning();
    expect(changed?.safeLinuxName).toBe("u_9_test" + suffix);
    const [renamed] = await db.update(user).set({ email: "other@example.org" }).where(eq(user.id, "a")).returning();
    expect(renamed?.safeLinuxName).toBe(changed?.safeLinuxName);
    const [fallback] = await db.update(user).set({ username: null }).where(eq(user.id, "a")).returning();
    expect(fallback?.safeLinuxName).toBe("other" + suffix);
    await db.delete(user).where(eq(user.id, "b"));
    const [replacement] = await db.insert(user).values({ ...bob, id: "c" }).returning();
    expect(replacement?.safeLinuxName).toMatch(/^root_h\d+$/);
    expect(replacement?.safeLinuxName).not.toBe(bob.safeLinuxName);
  } finally {
    await store.close();
  }
});

it("derives bounded Linux names from untrusted usernames and email local parts", async () => {
  const store = openDb({ driver: "pglite", dataDir: "memory://" });
  try {
    await runMigrations(store.inTransaction);
    const inputs = ["a.b", "a_b", "A.B", "_apt", "-start", "nobody", "www-data", "Петя", "z".repeat(128), null];
    const names = await Promise.all(inputs.map(async (username, index) => {
      const [created] = await store.db.insert(schema.user).values({
        id: String(index), username, name: "Display", email: index === 9 ? "李@example.net" : "Alias+" + index + "@example.net",
        safeLinuxName: "daemon", createdAt: new Date(), updatedAt: new Date(),
      }).returning();
      if (!created) throw new Error("Missing account");
      return created.safeLinuxName;
    }));
    expect(new Set(names).size).toBe(inputs.length);
    for (const name of names) expect(name).toMatch(/^[a-z_][a-z0-9_-]{0,31}$/);
    expect(names[0]).toMatch(/^a_b_h\d+$/);
    expect(names[3]).toMatch(/^_apt_h\d+$/);
    expect(names[4]).toMatch(/^u_-start_h\d+$/);
    expect(names[7]).toMatch(/^alias_7_h\d+$/);
    expect(names[8]).toHaveLength(32);
    expect(names[9]).toMatch(/^user_h\d+$/);
  } finally {
    await store.close();
  }
});
